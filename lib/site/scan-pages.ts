import type { CrawlResult } from './crawl';
import type { SiteScanReport } from './contracts';

export interface SiteScanPageRow {
  page_url: string;
  depth: number;
  status: string;
  title: string | null;
  error: string | null;
  links_found: number;
  findings: unknown[];
  good_marks: unknown[];
}

/**
 * Convert crawl output and page-level report evidence into persistence rows.
 * If redirects or duplicate discoveries produce the same URL more than once,
 * retain a scanned representation over a failed/skipped one.
 */
export function buildSiteScanPageRows(
  crawl: CrawlResult,
  report: SiteScanReport,
): SiteScanPageRow[] {
  const auditsByUrl = new Map(report.pageAudits.map((audit) => [audit.url, audit]));
  const pageRows = new Map<string, SiteScanPageRow>();

  for (const page of crawl.pages) {
    const audit = auditsByUrl.get(page.url);
    const row: SiteScanPageRow = {
      page_url: page.url,
      depth: page.depth,
      status: page.status,
      title: page.title ?? null,
      error: page.error ?? null,
      links_found: page.linksFound,
      findings: audit?.findings ?? [],
      good_marks: audit?.goodMarks ?? [],
    };
    const existing = pageRows.get(page.url);
    if (!existing || (existing.status !== 'scanned' && row.status === 'scanned')) {
      pageRows.set(page.url, row);
    }
  }

  return [...pageRows.values()];
}
