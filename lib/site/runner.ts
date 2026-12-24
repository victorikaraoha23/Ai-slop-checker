import { analyzeHtml } from '@/lib/analyze';
import { crawlWebsite, type CrawlResult } from './crawl';
import { aggregatePageAudits, type PageAudit } from './report';
import { detectBuilders, siteVerdict } from './fingerprints';
import { analyzeText } from '@/lib/text/ensemble';
import { extractVisibleText } from '@/lib/html';
import { recommendations } from '@/lib/recommend';
import { siteHostLabel } from './identity';
import { generateAiAnalysis } from './ai-analysis';
import type { SiteScanReport } from './contracts';

function mainContent(html: string, maxLength = 20_000): string {
  return extractVisibleText(html, { excludeNavigation: true, maxLength });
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
  const host = siteHostLabel(new URL(inputUrl).hostname);
  const crawl = await crawlWebsite(inputUrl, {
    maxPages: 20,
    maxDepth: 3,
    concurrency: 3,
    maxDurationMs: 15_000,
    requestTimeoutMs: 3_000,
    maxSitemaps: 3,
    onProgress: (progress) => onProgress?.(
      'crawling',
      'Crawled ' + progress.scanned + ' of ' + progress.discovered + ' discovered pages.',
      progress,
    ),
  });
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
  const renderingSummary = 'disabled; static HTML only';
  const coverage = crawl.scanned + ' of ' + crawl.discovered + ' discovered pages scanned (' +
    crawl.coverage + '%); ' + crawl.failed + ' failed and ' + crawl.skipped + ' skipped. ' +
    'JavaScript rendering: ' + renderingSummary + '.';
  // Include a bounded excerpt from every successfully scanned page, not just
  // the first eight. Deterministic checks already process the full HTML; this
  // gives the AI a representative view of the entire discovered crawl.
  const excerptLimit = Math.max(120, Math.floor(4_000 / scannedPages.length));
  const pageCopy = scannedPages
    .map((page) => [
      'URL: ' + page.url,
      'Title: ' + (page.title || 'not available'),
      mainContent(page.html ?? '', excerptLimit) || 'No visible text extracted.',
    ].join('\n'))
    .join('\n\n')
    .slice(0, 8_000);
  const aiResult = await generateAiAnalysis(host, designScore, findings, goodMarks, textAnalysis, coverage, pageCopy);
  const data: SiteScanReport['data'] = {
    host,
    url: primaryPage.url,
    site: { builders, verdict: siteVerdict(builders) },
    design: { score: designScore, findings, goodMarks },
    text: textAnalysis,
    aiAnalysis: aiResult.content,
    aiAnalysisStatus: aiResult.status,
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
