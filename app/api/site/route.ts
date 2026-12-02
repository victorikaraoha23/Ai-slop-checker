import { NextRequest } from 'next/server';
import { getOpenRouterConfig } from '@/lib/env';
import { analyzeHtml } from '@/lib/analyze';
import { crawlWebsite } from '@/lib/site/crawl';
import { aggregatePageAudits, type AggregatedFinding } from '@/lib/site/report';
import { detectBuilders, siteVerdict } from '@/lib/site/fingerprints';
import { analyzeText } from '@/lib/text/ensemble';
import { extractVisibleText } from '@/lib/html';
import { recommendations } from '@/lib/recommend';
import { jsonErr, jsonOk, normalizeUrl, rateLimit, readJson, clientIp, asString, readBoundedJsonResponse } from '@/lib/api';

export const maxDuration = 30;

function mainContent(html: string, maxLength = 20_000): string {
  return extractVisibleText(html, { excludeNavigation: true, maxLength });
}

async function generateAiAnalysis(
  host: string,
  score: number,
  findings: AggregatedFinding[],
  text: ReturnType<typeof analyzeText> | null,
  coverage: string,
): Promise<string | null> {
  const config = getOpenRouterConfig();
  if (!config) return null;
  try {
    const evidence = findings.slice(0, 8)
      .map((f) => f.title + ' (found on ' + f.affectedPages + ' pages): ' + f.note)
      .join('\n');
    const copy = text
      ? 'Experimental writing-style index: ' + text.verdict + ', ' + text.score + '/100 (always low confidence; not an authorship probability).'
      : 'No meaningful copy sample.';
    const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      signal: AbortSignal.timeout(6_000),
      headers: {
        Authorization: 'Bearer ' + config.apiKey,
        'Content-Type': 'application/json',
        'HTTP-Referer': 'https://ai-slop-checker.vercel.app',
        'X-Title': 'slopcheck',
      },
      body: JSON.stringify({
        model: config.model,
        messages: [
          {
            role: 'system',
            content: 'You are an expert website quality auditor. Write 3 short plain-text paragraphs: an evidence-based conclusion, the strongest observable issues, and one practical next step. Never infer whether content was written by a human or AI. The experimental writing-style index is not an authorship test or probability. Do not use markdown headings. Respect the stated page coverage and do not imply that unscanned pages were audited.',
          },
          {
            role: 'user',
            content: 'Site: ' + host + '\nObservable issue score: ' + score + '/100\nCoverage: ' + coverage + '\n' + copy + '\nEvidence:\n' + (evidence || 'No scored design/content findings.'),
          },
        ],
        temperature: 0.2,
        max_tokens: 280,
      }),
    });
    if (!res.ok) return null;
    const data = await readBoundedJsonResponse(res) as { choices?: Array<{ message?: { content?: unknown } }> };
    const output = data?.choices?.[0]?.message?.content;
    return typeof output === 'string' && output.trim() ? output.trim().slice(0, 1800) : null;
  } catch {
    return null;
  }
}

export async function POST(req: NextRequest) {
  try {
    const rate = await rateLimit('site:' + clientIp(req), 20);
    if (rate.unavailable) return jsonErr('Rate limiting service is temporarily unavailable.', 503);
    if (!rate.allowed) return jsonErr('Too many scans right now. Try again in a minute.', 429);

    const body = await readJson(req);
    const rawUrl = asString(body.url, 2048).trim();
    if (/^[a-z][a-z0-9+.-]*:\/\//i.test(rawUrl) && !/^https?:\/\//i.test(rawUrl)) {
      return jsonErr('Only public HTTP(S) website URLs are supported.', 400);
    }
    const url = normalizeUrl(rawUrl);
    const host = new URL(url).hostname.replace(/^www\./, '');
    const includeText = body.include_text !== false;

    // The synchronous Vercel route has a strict time budget. This first
    // integration deliberately scans a small, bounded sample; durable,
    // larger scans will move to background jobs in the next infrastructure step.
    const crawl = await crawlWebsite(url, {
      maxPages: 6,
      maxDepth: 2,
      concurrency: 3,
      maxDurationMs: 18_000,
      requestTimeoutMs: 4_000,
      maxSitemaps: 2,
    });

    const scannedPages = crawl.pages.filter(
      (page) => page.status === 'scanned' && typeof page.html === 'string',
    );
    if (!scannedPages.length) {
      const reason = crawl.robotsTxt === 'unavailable'
        ? 'The scan could not safely verify robots.txt, so no pages were fetched. Try again later.'
        : 'No pages could be scanned. The submitted page may be blocked by robots.txt or unavailable.';
      return jsonErr(reason, 422);
    }

    const pageAudits = scannedPages.map((page) => {
      const html = page.html ?? '';
      const analysis = analyzeHtml(html, mainContent(html, 5_000));
      return {
        url: page.url,
        findings: analysis.findings,
        goodMarks: analysis.goodMarks,
      };
    });
    const { findings, goodMarks } = aggregatePageAudits(pageAudits);

    // Count each distinct finding once. Prevalence is reported separately so
    // repeated site-wide defects do not inflate the score.
    const points = findings.reduce((sum, finding) => sum + finding.points, 0);
    const designScore = Math.max(0, Math.min(100, points));

    const primaryPage = scannedPages.find((page) => page.depth === 0) ?? scannedPages[0];
    const builders = detectBuilders(primaryPage.html ?? '', primaryPage.headers ?? {});

    let textAnalysis: ReturnType<typeof analyzeText> | null = null;
    if (includeText) {
      const copy = scannedPages
        .map((page) => mainContent(page.html ?? '', 5_000))
        .filter((value) => value.split(/\s+/).filter(Boolean).length >= 12)
        .join('\n\n')
        .slice(0, 20_000);
      if (copy.split(/\s+/).filter(Boolean).length >= 12) textAnalysis = analyzeText(copy);
    }

    const coverage = crawl.scanned + ' of ' + crawl.discovered + ' discovered pages scanned (' +
      crawl.coverage + '%); ' + crawl.failed + ' failed and ' + crawl.skipped + ' skipped.';
    const aiAnalysis = await generateAiAnalysis(host, designScore, findings, textAnalysis, coverage);

    return jsonOk({
      host,
      url: primaryPage.url,
      site: { builders, verdict: siteVerdict(builders) },
      design: { score: designScore, findings, goodMarks },
      text: textAnalysis,
      aiAnalysis,
      plan: recommendations(findings),
      crawl: {
        discovered: crawl.discovered,
        scanned: crawl.scanned,
        failed: crawl.failed,
        skipped: crawl.skipped,
        coverage: crawl.coverage,
        complete: crawl.complete,
        robotsTxt: crawl.robotsTxt,
        limits: crawl.limits,
        pages: crawl.pages.map(({ url: pageUrl, depth, status, title, error }) => ({
          url: pageUrl,
          depth,
          status,
          ...(title ? { title } : {}),
          ...(error ? { error } : {}),
        })),
      },
      checkedAt: new Date().toISOString(),
    });
  } catch (err: unknown) {
    return jsonErr(err instanceof Error ? err.message : 'Site scan failed.');
  }
}
