import { parseHtmlDocument, textContent, walkHtml, type HtmlNode } from '@/lib/html';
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
const DEFAULTS = { maxPages: 30, maxDepth: 3, concurrency: 3 };
const CEILINGS = { maxPages: 50, maxDepth: 5, concurrency: 4 };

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
    if (url.pathname.length > 1) url.pathname = url.pathname.replace(/\\/+$/, '');
    return url;
  } catch { return null; }
}

function pageLinks(html: string, page: URL) {
  const doc = parseHtmlDocument(html);
  const links = new Set<string>();
  let title: string | undefined;
  walkHtml(doc, (node: HtmlNode) => {
    if (node.tagName === 'a') {
      const href = node.attrs?.find((a) => a.name === 'href')?.value;
      if (href) {
        const normalized = normalizePageUrl(href, page);
        if (normalized) links.add(normalized.toString());
      }
    }
    if (node.tagName === 'title' && !title) title = textContent(node).trim().slice(0, 200);
  });
  return { links: [...links], title };
}

function sitemapLocations(xml: string): string[] {
  const doc = parseHtmlDocument(xml);
  const values: string[] = [];
  walkHtml(doc, (node: HtmlNode) => {
    if (node.tagName?.toLowerCase() === 'loc') {
      const value = textContent(node).trim();
      if (value) values.push(value);
    }
  });
  return values;
}

function allowedByRobots(robots: string, pathname: string): boolean {
  let active = false;
  const rules: Array<{ allow: boolean; path: string }> = [];
  for (const raw of robots.split(/\\r?\\n/)) {
    const line = raw.split('#')[0].trim();
    const match = /^(user-agent|allow|disallow)\\s*:\\s*(.*)$/i.exec(line);
    if (!match) continue;
    const key = match[1].toLowerCase();
    const value = match[2].trim();
    if (key === 'user-agent') active = value === '*' || value.toLowerCase() === 'slopcheck';
    else if (active && value && (key === 'allow' || key === 'disallow')) rules.push({ allow: key === 'allow', path: value });
  }
  const matched = rules.filter((r) => pathname.startsWith(r.path)).sort((a, b) => b.path.length - a.path.length);
  return matched.length === 0 || matched[0].allow;
}

async function fetchResource(url: string): Promise<string> {
  return (await safeFetchPage(url, { allowNonHtml: true })).html;
}

/** Same-host crawler. All page, robots and sitemap requests use the SSRF-safe fetcher. */
export async function crawlWebsite(input: string, options: CrawlOptions = {}): Promise<CrawlResult> {
  const start = new URL(input);
  if (!['http:', 'https:'].includes(start.protocol) || start.username || start.password ||
      (start.port && start.port !== (start.protocol === 'https:' ? '443' : '80'))) {
    throw new Error('Only public HTTP(S) URLs on standard ports are supported.');
  }
  const limits = resolveCrawlLimits(options);
  const origin = new URL(start.origin);
  let robots = '';
  let robotsTxt: CrawlResult['robotsTxt'] = 'unavailable';
  try {
    robots = await fetchResource(new URL('/robots.txt', origin).toString());
    robotsTxt = 'found';
  } catch (error) {
    robotsTxt = error instanceof Error && /404|410/.test(error.message) ? 'missing' : 'unavailable';
  }

  const sitemapUrls = new Set<string>();
  for (const line of robots.split(/\\r?\\n/)) {
    const match = /^\\s*sitemap\\s*:\\s*(\\S+)/i.exec(line);
    if (match) sitemapUrls.add(match[1]);
  }
  sitemapUrls.add(new URL('/sitemap.xml', origin).toString());
  const seeds = new Set<string>([start.toString()]);
  for (const sitemap of [...sitemapUrls].slice(0, 5)) {
    try {
      for (const loc of sitemapLocations(await fetchResource(sitemap)).slice(0, limits.maxPages * 2)) {
        const url = normalizePageUrl(loc, origin);
        if (url) seeds.add(url.toString());
      }
    } catch { /* Sitemap discovery is optional. */ }
  }

  const queue = [...seeds].map((url) => ({ url, depth: url === start.toString() ? 0 : 1 }));
  const queued = new Set(queue.map((item) => item.url));
  const visited = new Set<string>();
  const pages: CrawledPage[] = [];
  let discovered = queued.size;

  while (queue.length && pages.length < limits.maxPages) {
    const batch = queue.splice(0, Math.min(limits.concurrency, limits.maxPages - pages.length));
    const results = await Promise.all(batch.map(async (item) => {
      if (visited.has(item.url)) return null;
      visited.add(item.url);
      const parsed = new URL(item.url);
      if (robotsTxt === 'unavailable' || !allowedByRobots(robots, parsed.pathname)) {
        return { item, page: { url: item.url, depth: item.depth, status: 'skipped' as const,
          error: robotsTxt === 'unavailable' ? 'robots.txt unavailable; stopped conservatively' : 'Disallowed by robots.txt', linksFound: 0 }, links: [] as string[] };
      }
      try {
        const response = await safeFetchPage(item.url);
        const extracted = pageLinks(response.html, new URL(response.url));
        return { item, page: { url: response.url, depth: item.depth, status: 'scanned' as const,
          title: extracted.title, linksFound: extracted.links.length }, links: extracted.links };
      } catch (error) {
        return { item, page: { url: item.url, depth: item.depth, status: 'failed' as const,
          error: error instanceof Error ? error.message.slice(0, 240) : 'Fetch failed', linksFound: 0 }, links: [] as string[] };
      }
    }));
    for (const result of results) {
      if (!result) continue;
      pages.push(result.page);
      if (result.item.depth >= limits.maxDepth) continue;
      for (const link of result.links) {
        if (!queued.has(link) && !visited.has(link) && queued.size < limits.maxPages * 5) {
          queued.add(link); queue.push({ url: link, depth: result.item.depth + 1 }); discovered++;
        }
      }
    }
  }

  const scanned = pages.filter((p) => p.status === 'scanned').length;
  const failed = pages.filter((p) => p.status === 'failed').length;
  const skipped = pages.filter((p) => p.status === 'skipped').length;
  return { startUrl: start.toString(), pages, discovered, scanned, failed, skipped,
    coverage: discovered ? Math.round(scanned / discovered * 100) : 0, sitemapUrls: [...sitemapUrls],
    robotsTxt, limits, complete: queue.length === 0 };
}
