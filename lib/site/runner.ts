import { getOpenRouterConfig } from '@/lib/env';
import { analyzeHtml } from '@/lib/analyze';
import { crawlWebsite, type CrawlResult } from './crawl';
import { createSafeBrowserRenderer, isJavascriptShell } from './render';
import { aggregatePageAudits, type AggregatedFinding, type PageAudit } from './report';
import { detectBuilders, siteVerdict } from './fingerprints';
import { analyzeText } from '@/lib/text/ensemble';
import { extractVisibleText } from '@/lib/html';
import { recommendations } from '@/lib/recommend';
import { readBoundedJsonResponse } from '@/lib/api';
import { siteHostLabel } from './identity';

export interface SiteScanReport {
  data: {
    host: string;
    url: string;
    site: { builders: ReturnType<typeof detectBuilders>; verdict: string };
    design: { score: number; findings: ReturnType<typeof aggregatePageAudits>['findings']; goodMarks: ReturnType<typeof aggregatePageAudits>['goodMarks'] };
    text: ReturnType<typeof analyzeText> | null;
    aiAnalysis: string | null;
    plan: ReturnType<typeof recommendations>;
    crawl: {
      discovered: number; scanned: number; failed: number; skipped: number;
      coverage: number; complete: boolean; robotsTxt: CrawlResult['robotsTxt'];
      limits: CrawlResult['limits'];
      rendering: CrawlResult['rendering'];
      pages: Array<{ url: string; depth: number; status: string; title?: string; error?: string; rendered?: boolean; renderError?: string }>;
    };
    checkedAt: string;
  };
  pageAudits: PageAudit[];
}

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
      .map((finding) => finding.title + ' (found on ' + finding.affectedPages + ' pages): ' + finding.note)
      .join('\n');
    const copy = text
      ? 'Experimental writing-style index: ' + text.verdict + ', ' + text.score + '/100 (always low confidence; not an authorship probability).'
      : 'No meaningful copy sample.';
    const response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      signal: AbortSignal.timeout(3_500),
      headers: {
        Authorization: 'Bearer ' + config.apiKey,
        'Content-Type': 'application/json',
        'HTTP-Referer': 'https://ai-slop-checker-five.vercel.app',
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
    if (!response.ok) return null;
    const payload = await readBoundedJsonResponse(response) as { choices?: Array<{ message?: { content?: unknown } }> };
    const output = payload?.choices?.[0]?.message?.content;
    return typeof output === 'string' && output.trim() ? output.trim().slice(0, 1800) : null;
  } catch {
    return null;
  }
}

export async function runSiteScan(
  inputUrl: string,
  onProgress?: (
    stage: string,
    message: string,
    crawl?: Pick<CrawlResult, 'discovered' | 'scanned' | 'failed' | 'skipped' | 'coverage' | 'complete' | 'robotsTxt'>,
  ) => Promise<void>,
  includeText = true,
): Promise<{ report: SiteScanReport; crawl: CrawlResult }> {
  const host = new URL(inputUrl).hostname.replace(/^www\./, '');
  const renderer = createSafeBrowserRenderer(inputUrl, { maxDurationMs: 7_000, maxPages: 3 });
  let crawl: CrawlResult;
  try {
    crawl = await crawlWebsite(inputUrl, {
      maxPages: 20,
      maxDepth: 3,
      concurrency: 3,
      maxDurationMs: 15_000,
      requestTimeoutMs: 3_000,
      maxSitemaps: 3,
      ...(renderer.enabled ? {
        renderPage: async (url: string, html: string, robotsTxt: string, crawlDeadline: number) => {
          if (isJavascriptShell(html)) {
            await onProgress?.('rendering', 'Rendering JavaScript-driven page content in the isolated browser service.');
          }
          return renderer.renderPage(url, html, robotsTxt, crawlDeadline);
        },
      } : {}),
      onProgress: (progress) => onProgress?.(
        'crawling',
        'Crawled ' + progress.scanned + ' of ' + progress.discovered + ' discovered pages.',
        progress,
      ),
    });
  } finally {
    await renderer.close();
  }
  const scannedPages = crawl.pages.filter(
    (page) => page.status === 'scanned' && typeof page.html === 'string',
  );
  if (!scannedPages.length) {
    const reason = crawl.robotsTxt === 'unavailable'
      ? 'The scan could not safely verify robots.txt, so no pages were fetched. Try again later.'
      : 'No pages could be scanned. The submitted page may be blocked by robots.txt or unavailable.';
    throw new Error(reason);
  }

  await onProgress?.('analyzing', 'Crawl finished. Analyzing page evidence.', crawl);

  const pageAudits: PageAudit[] = scannedPages.map((page) => {
    const analysis = analyzeHtml(page.html ?? '');
    return { url: page.url, findings: analysis.findings, goodMarks: analysis.goodMarks };
  });
  const { findings, goodMarks } = aggregatePageAudits(pageAudits);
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

  await onProgress?.('reporting', 'Building evidence-backed report.', crawl);
  const renderingSummary = crawl.rendering.enabled
    ? crawl.rendering.rendered + ' rendered, ' + crawl.rendering.failed + ' failed, ' + crawl.rendering.skipped + ' skipped'
    : 'disabled; static HTML only';
  const coverage = crawl.scanned + ' of ' + crawl.discovered + ' discovered pages scanned (' +
    crawl.coverage + '%); ' + crawl.failed + ' failed and ' + crawl.skipped + ' skipped. ' +
    'JavaScript rendering: ' + renderingSummary + '.';
  const aiAnalysis = await generateAiAnalysis(host, designScore, findings, textAnalysis, coverage);
  const data: SiteScanReport['data'] = {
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
      rendering: crawl.rendering,
      pages: crawl.pages.map(({ url, depth, status, title, error, rendered, renderError }) => ({
        url, depth, status, rendered: rendered ?? false,
        ...(title ? { title } : {}),
        ...(error ? { error } : {}),
        ...(renderError ? { renderError } : {}),
      })),
    },
    checkedAt: new Date().toISOString(),
  };
  return { report: { data, pageAudits }, crawl };
}
