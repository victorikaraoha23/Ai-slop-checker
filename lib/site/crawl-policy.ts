/**
 * Pure crawl URL and resource-limit policy.
 *
 * Kept independent from crawl execution so URL scope and hard ceilings can be
 * tested without invoking network, robots, sitemap, or rendering behaviour.
 */
import { normalizeHostname } from './robots';

const DEFAULTS = { maxPages: 30, maxDepth: 3, concurrency: 3 };
const CEILINGS = { maxPages: 50, maxDepth: 5, concurrency: 4 };

export function resolveCrawlLimits(options: {
  maxPages?: number;
  maxDepth?: number;
  concurrency?: number;
} = {}) {
  const clamp = (value: number | undefined, fallback: number, min: number, max: number) =>
    Number.isFinite(value) ? Math.max(min, Math.min(max, Math.floor(value as number))) : fallback;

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
    for (const key of [...url.searchParams.keys()]) {
      if (/^(?:utm_[a-z0-9_]+|gclid|dclid|fbclid|msclkid|mc_cid|mc_eid|_ga|_gl)$/i.test(key)) {
        url.searchParams.delete(key);
      }
    }
    url.searchParams.sort();
    if (url.pathname.length > 1) url.pathname = url.pathname.replace(/\/+$/, '');
    return url;
  } catch {
    return null;
  }
}


/** Prioritize the pages most useful to a business-site audit within a fixed crawl budget. */
export function crawlUrlPriority(raw: string): number {
  let pathname = '';
  try { pathname = new URL(raw).pathname.toLowerCase(); } catch { return 0; }
  if (pathname === '/') return 100;
  if (/\.(?:pdf|png|jpe?g|gif|webp|svg|zip|xml|json|css|js)$/i.test(pathname)) return -100;
  if (/(?:^|\/)(?:pricing|plans|price|products?|services?|features?|solutions?|compare|demo|book|checkout)(?:\/|$|-)/.test(pathname)) return 80;
  if (/(?:^|\/)(?:about|company|contact|faq|help|support|customers?|case-studies|testimonials?|reviews?)(?:\/|$|-)/.test(pathname)) return 60;
  if (/(?:^|\/)(?:docs?|documentation|resources?|integrations?)(?:\/|$|-)/.test(pathname)) return 40;
  if (/(?:^|\/)(?:blog|news|articles?)(?:\/|$|-)/.test(pathname)) return 20;
  if (/(?:^|\/)(?:login|signin|sign-in|signup|sign-up|register|cart|account|admin)(?:\/|$|-)/.test(pathname)) return -40;
  return 0;
}
