import { parseHtmlDocument, textContent, walkHtml, walkVisibleHtml, type HtmlNode } from '@/lib/html';
import { safeFetchPage } from '@/lib/safe-fetch';

export interface CrawlOptions { maxPages?: number; maxDepth?: number; concurrency?: number }
export interface CrawledPage {
  url: string; depth: number; status: 'scanned' | 'failed' | 'skipped';
  title?: string; error?: string; linksFound: number;
}
export interface CrawlResult {
  startUrl: string; pages: CrawledPage[]; discovered: number; scanned: number;
  failed: number; skipped: number; coverage: number; sitemapUrls: string[];
  robotsTxt: 'found' | 'missing' | 'unavailable';
  limits: { maxPages: number; maxDepth: number; concurrency: number }; complete: boolean;
}
type FetchResult = { url: string; html: string; headers: Record<string, string> };
type Fetcher = (url: string, options?: { allowNonHtml?: boolean; allowedHost?: string; allowUrl?: (url: URL) => boolean }) => Promise<FetchResult>;
const DEFAULTS = { maxPages: 30, maxDepth: 3, concurrency: 3 };
const CEILINGS = { maxPages: 50, maxDepth: 5, concurrency: 4 };
const MAX_SITEMAPS = 5;

export function resolveCrawlLimits(options: CrawlOptions = {}) {
  const clamp = (v: number | undefined, fallback: number, min: number, max: number) =>
    Number.isFinite(v) ? Math.max(min, Math.min(max, Math.floor(v as number))) : fallback;
  return {
    maxPages: clamp(options.maxPages, DEFAULTS.maxPages, 1, CEILINGS.maxPages),
    maxDepth: clamp(options.maxDepth, DEFAULTS.maxDepth, 0, CEILINGS.maxDepth),
    concurrency: clamp(options.concurrency, DEFAULTS.concurrency, 1, CEILINGS.concurrency),
  };
}

export function normalizePageUrl(raw: string, base: URL): URL | null {
  try {
    const url = new URL(raw, base);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return null;
    if (url.hostname.toLowerCase() !== base.hostname.toLowerCase()) return null;
    if (url.port && url.port !== (url.protocol === 'https:' ? '443' : '80')) return null;
    url.hash = '';
    if (url.pathname.length > 1) url.pathname = url.pathname.replace(/\/+$/, '');
    return url;
  } catch { return null; }
}

function pageLinks(html: string, page: URL) {
  const doc = parseHtmlDocument(html);
  const links = new Set<string>();
  let title: string | undefined;
  walkHtml(doc, (node: HtmlNode) => {
    if (node.tagName === 'title' && !title) title = textContent(node).trim().slice(0, 200);
  });
  walkVisibleHtml(doc, (node: HtmlNode) => {
    if (node.tagName === 'a') {
      const href = node.attrs?.find((a) => a.name === 'href')?.value;
      if (href) {
        const normalized = normalizePageUrl(href, page);
        if (normalized) links.add(normalized.toString());
      }
    }
  });
  return { links: [...links], title };
}

