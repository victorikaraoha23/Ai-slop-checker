import type { analyzeText } from '@/lib/text/ensemble';
import type { recommendations } from '@/lib/recommend';
import type { detectBuilders } from './fingerprints';
import type { CrawlResult } from './crawl';
import type { AiAnalysisStatus } from './ai-analysis';
import type { AggregatedFinding, AggregatedGoodMark, PageAudit } from './report';

/**
 * Stable application contract returned by the site-scan workflow and persisted
 * by the scan store. Kept separate from orchestration to avoid making storage
 * depend on the runner implementation.
 */
export interface SiteScanReport {
  data: {
    host: string;
    url: string;
    site: { builders: ReturnType<typeof detectBuilders>; verdict: string };
    design: {
      score: number;
      findings: AggregatedFinding[];
      goodMarks: AggregatedGoodMark[];
    };
    text: ReturnType<typeof analyzeText> | null;
    aiAnalysis: string | null;
    aiAnalysisStatus: AiAnalysisStatus;
    plan: ReturnType<typeof recommendations>;
    crawl: {
      discovered: number;
      scanned: number;
      failed: number;
      skipped: number;
      coverage: number;
      complete: boolean;
      robotsTxt: CrawlResult['robotsTxt'];
      limits: CrawlResult['limits'];
      rendering: CrawlResult['rendering'];
      pages: Array<Pick<
        CrawlResult['pages'][number],
        'url' | 'depth' | 'status' | 'title' | 'error' | 'rendered' | 'renderError'
      >>;
    };
    checkedAt: string;
  };
  pageAudits: PageAudit[];
}
