import { parseHtmlDocument, textContent, walkHtml, walkVisibleHtml, type HtmlNode } from '@/lib/html';
import { safeFetchPage } from '@/lib/safe-fetch';
import { allowedByRobots, normalizeHostname } from './robots';

export interface CrawlProgress {
  discovered: number;
  scanned: number;
  failed: number;
  skipped: number;
  coverage: number;
  complete: boolean;
  robotsTxt: 'found' | 'missing' | 'unavailable';
}
export interface CrawlOptions {
  maxPages?: number;
  maxDepth?: number;
  concurrency?: number;
  maxDurationMs?: number;
  requestTimeoutMs?: number;
  maxSitemaps?: number;
  onProgress?: (progress: CrawlProgress) => Promise<void> | void;
  renderPage?: (url: string, html: string, robotsTxt: string, crawlDeadline: number) => Promise<{
    html: string;
    attempted: boolean;
    rendered: boolean;
    finalUrl?: string;
    error?: string;
  }>;
}
export interface CrawledPage {
  url: string;
  depth: number;
  status: 'scanned' | 'failed' | 'skipped';
  title?: string;
  error?: string;
  linksFound: number;
  html?: string;
  headers?: Record<string, string>;
  rendered?: boolean;
  renderError?: string;
}
export interface CrawlResult {
  startUrl: string; pages: CrawledPage[]; discovered: number; scanned: number;
  failed: number; skipped: number; coverage: number; sitemapUrls: string[];
  robotsTxt: 'found' | 'missing' | 'unavailable';
  limits: { maxPages: number; maxDepth: number; concurrency: number }; complete: boolean;
  rendering: { enabled: boolean; attempted: number; rendered: number; failed: number; skipped: number };
}
type FetchResult = { url: string; html: string; headers: Record<string, string> };
type Fetcher = (url: string, options?: { allowNonHtml?: boolean; allowedHost?: string; allowUrl?: (url: URL) => boolean; timeoutMs?: number }) => Promise<FetchResult>;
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
    if (normalizeHostname(url.hostname) !== normalizeHostname(base.hostname)) return null;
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

function sitemapDocument(xml: string): { type: 'index' | 'urlset' | 'unknown'; locations: string[] } {
  const doc = parseHtmlDocument(xml);
  let type: 'index' | 'urlset' | 'unknown' = 'unknown';
  const locations: string[] = [];
  walkVisibleHtml(doc, (node: HtmlNode) => {
    const tag = node.tagName?.toLowerCase();
    if (tag === 'sitemapindex') type = 'index';
    if (tag === 'urlset') type = 'urlset';
    if (tag === 'loc') {
      const value = textContent(node).trim();
      if (value) locations.push(value);
    }
  });
  return { type, locations };
}

async function fetchWithBoundary(fetcher: Fetcher, url: string, origin: URL, allowNonHtml = true,
  allowUrl?: (url: URL) => boolean): Promise<FetchResult> {
  return fetcher(url, {
    allowNonHtml,
    allowedHost: origin.hostname,
    allowUrl: (candidate) => normalizeHostname(candidate.hostname) === normalizeHostname(origin.hostname) &&
      (!candidate.port || candidate.port === (candidate.protocol === 'https:' ? '443' : '80')) &&
      (!allowUrl || allowUrl(candidate)),
  });
}

async function discoverSitemaps(fetcher: Fetcher, sitemapSeeds: string[], origin: URL, maxPages: number, maxSitemaps = MAX_SITEMAPS) {
  const seen = new Set<string>();
  const pageUrls = new Set<string>();
  const queue = sitemapSeeds.slice(0, maxSitemaps);
  while (queue.length && seen.size < maxSitemaps) {
    const raw = queue.shift()!;
    const sitemap = normalizePageUrl(raw, origin);
    if (!sitemap || seen.has(sitemap.toString())) continue;
    seen.add(sitemap.toString());
    try {
      const response = await fetchWithBoundary(fetcher, sitemap.toString(), origin);
      const parsed = sitemapDocument(response.html);
      if (parsed.type === 'index') {
        for (const child of parsed.locations) {
          const normalized = normalizePageUrl(child, origin);
          if (normalized && !seen.has(normalized.toString()) && queue.length + seen.size < maxSitemaps) {
            queue.push(normalized.toString());
          }
        }
      } else if (parsed.type === 'urlset') {
        for (const loc of parsed.locations) {
          const normalized = normalizePageUrl(loc, origin);
          if (normalized) pageUrls.add(normalized.toString());
          if (pageUrls.size >= maxPages * 2) break;
        }
      }
    } catch { /* Sitemap discovery is optional; page links remain a fallback. */ }
  }
  return { sitemapUrls: [...seen], pageUrls: [...pageUrls] };
}

/** Same-host crawler. Every redirect is checked before its destination is requested. */
export async function crawlWebsite(input: string, options: CrawlOptions = {}, fetcher: Fetcher = safeFetchPage): Promise<CrawlResult> {
  const rawStart = new URL(input);
  if (!['http:', 'https:'].includes(rawStart.protocol) || rawStart.username || rawStart.password ||
      (rawStart.port && rawStart.port !== (rawStart.protocol === 'https:' ? '443' : '80'))) {
    throw new Error('Only public HTTP(S) URLs on standard ports are supported.');
  }
  const origin = new URL(rawStart.origin);
  const start = normalizePageUrl(rawStart.toString(), origin)!;
  const limits = resolveCrawlLimits(options);
  const maxDurationMs = Number.isFinite(options.maxDurationMs)
    ? Math.max(1000, Math.min(25_000, Math.floor(options.maxDurationMs as number))) : 20_000;
  const requestTimeoutMs = Number.isFinite(options.requestTimeoutMs)
    ? Math.max(250, Math.min(15_000, Math.floor(options.requestTimeoutMs as number))) : 15_000;
  const maxSitemaps = Number.isFinite(options.maxSitemaps)
    ? Math.max(1, Math.min(MAX_SITEMAPS, Math.floor(options.maxSitemaps as number))) : MAX_SITEMAPS;
  const deadline = Date.now() + maxDurationMs;
  const boundedFetcher: Fetcher = async (target, fetchOptions = {}) => {
    const remaining = deadline - Date.now();
    if (remaining <= 0) throw new Error('Crawl time budget exceeded.');
    return fetcher(target, {
      ...fetchOptions,
      timeoutMs: Math.max(1, Math.min(requestTimeoutMs, remaining)),
    });
  };
  let robots = '';
  let robotsTxt: CrawlResult['robotsTxt'] = 'unavailable';
  try {
    robots = (await fetchWithBoundary(boundedFetcher, new URL('/robots.txt', origin).toString(), origin)).html;
    robotsTxt = 'found';
  } catch (error) {
    robotsTxt = error instanceof Error && /(?:returned )?(?:404|410)\b/.test(error.message) ? 'missing' : 'unavailable';
  }

  const pages: CrawledPage[] = [];
  const rendering = { enabled: Boolean(options.renderPage), attempted: 0, rendered: 0, failed: 0, skipped: 0 };
  if (robotsTxt === 'unavailable') {
    pages.push({ url: start.toString(), depth: 0, status: 'skipped',
      error: 'robots.txt unavailable; stopped conservatively', linksFound: 0 });
    return { startUrl: start.toString(), pages, discovered: 1, scanned: 0, failed: 0, skipped: 1,
      coverage: 0, sitemapUrls: [], robotsTxt, limits, complete: true, rendering };
  }

  const sitemapSeeds: string[] = [];
  for (const line of robots.split(/\r?\n/)) {
    const match = /^\s*sitemap\s*:\s*(\S+)/i.exec(line);
    if (match) sitemapSeeds.push(match[1]);
  }
  sitemapSeeds.push(new URL('/sitemap.xml', origin).toString());
  const sitemap = await discoverSitemaps(boundedFetcher, sitemapSeeds, origin, limits.maxPages, maxSitemaps);
  const seeds = new Set<string>([start.toString()]);
  if (limits.maxDepth >= 1) for (const url of sitemap.pageUrls) seeds.add(url);

  const queue = [...seeds].map(url => ({ url, depth: url === start.toString() ? 0 : 1 }));
  const queued = new Set(queue.map(item => item.url));
  const visited = new Set<string>();
  let discovered = queued.size;

  while (queue.length && pages.length < limits.maxPages) {
    const batch = queue.splice(0, Math.min(limits.concurrency, limits.maxPages - pages.length));
    const results = await Promise.all(batch.map(async item => {
      if (visited.has(item.url)) return null;
      visited.add(item.url);
      const parsed = new URL(item.url);
      if (!allowedByRobots(robots, parsed.pathname + parsed.search)) {
        return { page: { url: item.url, depth: item.depth, status: 'skipped' as const,
          error: 'Disallowed by robots.txt', linksFound: 0 }, links: [] as string[] };
      }
      try {
        const response = await fetchWithBoundary(boundedFetcher, item.url, origin, false,
          candidate => allowedByRobots(robots, candidate.pathname + candidate.search));
        const finalUrl = normalizePageUrl(response.url, origin);
        if (!finalUrl) throw new Error('Redirect left the submitted hostname.');
        let html = response.html;
        let rendered = false;
        let renderError: string | undefined;
        let linkBaseUrl = new URL(response.url);
        if (options.renderPage) {
          let renderAttemptCounted = false;
          try {
            const result = await options.renderPage(finalUrl.toString(), html, robots, deadline);
            if (result.attempted) {
              rendering.attempted++;
              renderAttemptCounted = true;
            }
            if (result.rendered) {
              const renderedFinalUrl = result.finalUrl ? new URL(result.finalUrl) : finalUrl;
              const normalizedRenderedFinalUrl = normalizePageUrl(renderedFinalUrl.toString(), origin);
              if (
                !normalizedRenderedFinalUrl ||
                !allowedByRobots(robots, renderedFinalUrl.pathname + renderedFinalUrl.search)
              ) {
                rendering.failed++;
                renderError = 'Rendered redirect left the permitted crawl scope.';
                rendering.skipped++;
              } else {
                html = result.html;
                // Preserve the browser's trailing slash because it changes relative-link resolution.
                linkBaseUrl = renderedFinalUrl;
                rendered = true;
                rendering.rendered++;
              }
            } else {
              rendering.skipped++;
            }
            if (result.error) {
              renderError = result.error.slice(0, 160);
              if (result.attempted) rendering.failed++;
            }
          } catch (error) {
            if (!renderAttemptCounted) rendering.attempted++;
            rendering.failed++;
            renderError = error instanceof Error ? error.message.slice(0, 160) : 'Browser rendering failed.';
          }
        }
        const extracted = pageLinks(html, linkBaseUrl);
        return { page: { url: finalUrl.toString(), depth: item.depth, status: 'scanned' as const,
          title: extracted.title, linksFound: extracted.links.length, html, headers: response.headers,
          rendered, ...(renderError ? { renderError } : {}) }, links: extracted.links };
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Fetch failed';
        const blockedByRobots = message.toLowerCase().includes('disallowed by robots.txt') || message.toLowerCase().includes('crawl time budget exceeded');
        return { page: { url: item.url, depth: item.depth, status: blockedByRobots ? 'skipped' as const : 'failed' as const,
          error: message.slice(0, 240), linksFound: 0 }, links: [] as string[] };
      }
    }));
    for (let i = 0; i < results.length; i++) {
      const result = results[i];
      if (!result) continue;
      pages.push(result.page);
      const item = batch[i];
      if (result.page.status !== 'scanned' || item.depth >= limits.maxDepth) continue;
      for (const link of result.links) {
        if (!queued.has(link) && !visited.has(link) && queued.size < limits.maxPages * 5) {
          queued.add(link); queue.push({ url: link, depth: item.depth + 1 }); discovered++;
        }
      }
    }
    const scannedSoFar = pages.filter(p => p.status === 'scanned').length;
    const failedSoFar = pages.filter(p => p.status === 'failed').length;
    const skippedSoFar = pages.filter(p => p.status === 'skipped').length;
    await options.onProgress?.({
      discovered,
      scanned: scannedSoFar,
      failed: failedSoFar,
      skipped: skippedSoFar,
      coverage: discovered ? Math.round(scannedSoFar / discovered * 100) : 0,
      complete: queue.length === 0,
      robotsTxt,
    });
  }

  const scanned = pages.filter(p => p.status === 'scanned').length;
  const failed = pages.filter(p => p.status === 'failed').length;
  const skipped = pages.filter(p => p.status === 'skipped').length;
  return { startUrl: start.toString(), pages, discovered, scanned, failed, skipped,
    coverage: discovered ? Math.round(scanned / discovered * 100) : 0,
    sitemapUrls: sitemap.sitemapUrls, robotsTxt, limits, complete: queue.length === 0, rendering };
}
