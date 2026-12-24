import assert from 'node:assert/strict';
import test from 'node:test';
import { crawlWebsite } from '../lib/site/crawl';
import { crawlUrlPriority, normalizePageUrl, resolveCrawlLimits } from '../lib/site/crawl-policy';
import { allowedByRobots } from '../lib/site/robots';
import { safeFetchPage } from '../lib/safe-fetch';
import { aggregatePageAudits } from '../lib/site/report';

test('crawler URL normalization enforces same-host HTTP(S) boundaries', () => {
  const base = new URL('https://example.com/start');
  assert.equal(normalizePageUrl('/about#team', base)?.toString(), 'https://example.com/about');
  assert.equal(normalizePageUrl('https://example.com/about/', base)?.toString(), 'https://example.com/about');
  assert.equal(normalizePageUrl('https://attacker.example/collect', base), null);
  assert.equal(normalizePageUrl('http://example.com:8080/', base), null);
  assert.equal(normalizePageUrl('javascript:alert(1)', base), null);
  assert.equal(normalizePageUrl('https://user:pass@example.com/', base), null);
  assert.equal(normalizePageUrl('/pricing?utm_source=newsletter&plan=pro#details', base)?.toString(), 'https://example.com/pricing?plan=pro');
  assert.equal(normalizePageUrl('/pricing?b=2&a=1', base)?.toString(), 'https://example.com/pricing?a=1&b=2');
  const ipv6Base = new URL('https://[2606:4700:4700::1111]/');
  assert.equal(
    normalizePageUrl('/about', ipv6Base)?.toString(),
    'https://[2606:4700:4700::1111]/about',
    'same IPv6 hostname remains in scope',
  );
  assert.equal(
    normalizePageUrl('https://[2606:4700:4700::1001]/about', ipv6Base),
    null,
    'different IPv6 hostname is rejected',
  );
});


test('crawler prioritizes commercial and trust pages over generic articles', () => {
  assert.ok(crawlUrlPriority('https://example.com/pricing') > crawlUrlPriority('https://example.com/blog/launch'));
  assert.ok(crawlUrlPriority('https://example.com/about') > crawlUrlPriority('https://example.com/blog/launch'));
  assert.ok(crawlUrlPriority('https://example.com/') > crawlUrlPriority('https://example.com/pricing'));
  assert.ok(crawlUrlPriority('https://example.com/login') < crawlUrlPriority('https://example.com/features'));
});

test('crawler limits clamp to finite hard ceilings', () => {
  assert.deepEqual(resolveCrawlLimits({ maxPages: 9999, maxDepth: 9999, concurrency: 9999 }),
    { maxPages: 50, maxDepth: 5, concurrency: 4 });
  assert.deepEqual(resolveCrawlLimits({ maxPages: -1, maxDepth: -1, concurrency: 0 }),
    { maxPages: 1, maxDepth: 0, concurrency: 1 });
  assert.deepEqual(resolveCrawlLimits({ maxPages: Number.NaN }),
    { maxPages: 30, maxDepth: 3, concurrency: 3 });
});

test('robots parser supports wildcard paths, grouped agents, specific groups and Allow tie-breaks', () => {
  assert.equal(allowedByRobots('User-agent: *\nDisallow: /*', '/private'), false);
  assert.equal(allowedByRobots('User-agent: slopcheck\nUser-agent: otherbot\nDisallow: /private', '/private/a'), false);
  assert.equal(allowedByRobots('User-agent: *\nDisallow: /\nUser-agent: slopcheck\nAllow: /public', '/public'), true);
  assert.equal(allowedByRobots('User-agent: *\nDisallow: /same\nAllow: /same', '/same'), true);
  assert.equal(allowedByRobots('User-agent: *\nDisallow: /private$', '/private'), false);
  assert.equal(allowedByRobots('User-agent: *\nDisallow: /private$', '/private/child'), true);
});

test('crawlWebsite exercises robots, sitemap index, depth zero, deduplication and concurrency', async () => {
  const calls: string[] = [];
  const progress: Array<{ scanned: number; discovered: number }> = [];
  let active = 0;
  let peak = 0;
  const fixtures: Record<string, string> = {
    'https://example.com/robots.txt': 'User-agent: *\nAllow: /\nSitemap: https://example.com/sitemap-index.xml',
    'https://example.com/sitemap-index.xml': '<sitemapindex><sitemap><loc>https://example.com/child.xml</loc></sitemap></sitemapindex>',
    'https://example.com/child.xml': '<urlset><url><loc>https://example.com/</loc></url><url><loc>https://example.com/about/</loc></url></urlset>',
    'https://example.com/': '<html><head><title>Home</title></head><body><a href="/about/">About</a><a href="https://evil.example/">Offsite</a></body></html>',
    'https://example.com/about': '<html><head><title>About</title></head><body>About</body></html>',
    'https://example.com/sitemap.xml': '<urlset></urlset>',
  };
  const fakeFetch = async (url: string, opts?: { allowNonHtml?: boolean; allowedHost?: string; allowUrl?: (url: URL) => boolean }) => {
    const parsed = new URL(url);
    assert.equal(parsed.hostname, opts?.allowedHost);
    assert.equal(opts?.allowUrl?.(parsed) ?? true, true);
    calls.push(url);
    active++; peak = Math.max(peak, active);
    await Promise.resolve();
    active--;
    if (!(url in fixtures)) throw new Error('Fetch returned 404.');
    return { url, html: fixtures[url], headers: { 'content-type': 'text/html' } };
  };
  const result = await crawlWebsite('https://example.com/', {
    maxPages: 10, maxDepth: 1, concurrency: 2,
    onProgress: value => { progress.push({ scanned: value.scanned, discovered: value.discovered }); },
  }, fakeFetch);
  assert.equal(result.scanned, 2);
  assert.ok(progress.length >= 1, 'crawler should emit progress after each completed batch');
  assert.equal(progress.at(-1)?.scanned, 2);
  assert.equal(result.pages.some(p => p.url === 'https://example.com/about'), true);
  assert.equal(result.pages.filter(p => p.url === 'https://example.com/').length, 1);
  assert.equal(result.sitemapUrls.includes('https://example.com/child.xml'), true);
  assert.equal(result.pages.find(p => p.url === 'https://example.com/')?.html, fixtures['https://example.com/']);
  assert.equal(result.pages.find(p => p.url === 'https://example.com/')?.headers?.['content-type'], 'text/html');
  assert.equal(calls.some(url => url.includes('evil.example')), false);
  assert.ok(peak <= 2);

  calls.length = 0;
  const shallow = await crawlWebsite('https://example.com/', { maxPages: 10, maxDepth: 0 }, fakeFetch);
  assert.equal(shallow.scanned, 1);
  assert.equal(shallow.pages.length, 1);
  assert.equal(shallow.pages[0].url, 'https://example.com/');
});

test('crawl stops immediately when robots cannot be retrieved', async () => {
  const calls: string[] = [];
  const fakeFetch = async (url: string) => { calls.push(url); throw new Error('The website request timed out.'); };
  const result = await crawlWebsite('https://example.com/', {}, fakeFetch);
  assert.deepEqual(calls, ['https://example.com/robots.txt']);
  assert.equal(result.robotsTxt, 'unavailable');
  assert.equal(result.skipped, 1);
});

test('safe fetch rejects cross-host and robots-disallowed URLs before network access', async () => {
  await assert.rejects(
    safeFetchPage('https://attacker.example/path', { allowedHost: 'example.com' }),
    /submitted hostname/,
  );
  await assert.rejects(
    safeFetchPage('https://example.com/private', {
      allowedHost: 'example.com',
      allowUrl: candidate => !candidate.pathname.startsWith('/private'),
    }),
    /disallowed by robots.txt/,
  );
});
 
test('robots wildcard matching stays bounded for adversarial patterns', () => {
  const hostileRule = 'User-agent: *\nDisallow: /' + 'a*'.repeat(80) + 'b';
  const longPath = '/' + 'a'.repeat(8000);
  const started = Date.now();
  assert.equal(allowedByRobots(hostileRule, longPath), true);
  assert.ok(Date.now() - started < 250, 'wildcard matching should not catastrophically backtrack');
});

test('relative links resolve against the actual redirected URL, not its canonicalized path', async () => {
  const fixtures: Record<string, { url: string; html: string }> = {
    'https://example.com/robots.txt': { url: 'https://example.com/robots.txt', html: 'User-agent: *\nAllow: /' },
    'https://example.com/sitemap.xml': { url: 'https://example.com/sitemap.xml', html: '<urlset></urlset>' },
    'https://example.com/docs': { url: 'https://example.com/docs/', html: '<html><body><a href="intro">Intro</a></body></html>' },
    'https://example.com/docs/intro': { url: 'https://example.com/docs/intro', html: '<html><body>Intro</body></html>' },
  };
  const requested: string[] = [];
  const fakeFetch = async (url: string) => {
    requested.push(url);
    const fixture = fixtures[url];
    if (!fixture) throw new Error('Fetch returned 404.');
    return { ...fixture, headers: { 'content-type': 'text/html' } };
  };
  const result = await crawlWebsite('https://example.com/docs', { maxPages: 5, maxDepth: 1 }, fakeFetch);
  assert.ok(requested.includes('https://example.com/docs/intro'));
  assert.ok(result.pages.some(page => page.url === 'https://example.com/docs/intro' && page.status === 'scanned'));
});

test('crawler applies a bounded per-request timeout and a capped sitemap budget', async () => {
  const calls: Array<{ url: string; timeoutMs?: number }> = [];
  const fixtures: Record<string, string> = {
    'https://example.com/robots.txt': 'User-agent: *\nAllow: /\nSitemap: https://example.com/map.xml',
    'https://example.com/map.xml': '<urlset><url><loc>https://example.com/</loc></url></urlset>',
    'https://example.com/': '<html><body><h1>Home</h1></body></html>',
  };
  const fakeFetch = async (url: string, options?: { allowNonHtml?: boolean; allowedHost?: string; allowUrl?: (url: URL) => boolean; timeoutMs?: number }) => {
    calls.push({ url, timeoutMs: options?.timeoutMs });
    if (!(url in fixtures)) throw new Error('Fetch returned 404.');
    return { url, html: fixtures[url], headers: { 'content-type': 'text/html' } };
  };
  const result = await crawlWebsite('https://example.com/', {
    maxPages: 2, maxDepth: 1, concurrency: 1,
    maxDurationMs: 5_000, requestTimeoutMs: 1_200, maxSitemaps: 1,
  }, fakeFetch);
  assert.equal(result.scanned, 1);
  assert.ok(calls.every(call => typeof call.timeoutMs === 'number' && call.timeoutMs <= 1_200));
  assert.equal(calls.filter(call => call.url.endsWith('.xml')).length, 1);
});

test('page audit aggregation deduplicates score while reporting prevalence', () => {
  const placeholder = {
    id: 'copy-placeholder', category: 'copy' as const, title: 'Unfinished placeholder content',
    points: 8, roast: 'Draft content remains.', note: 'A TODO marker is visible.',
    evidence: [{ label: 'TODO: replace this' }],
  };
  const seo = {
    id: 'seo-desc', category: 'layout' as const, title: 'SEO: Add a page description',
    points: 0, roast: 'Add a summary.', note: 'No description was found.',
    evidence: [{ label: 'Missing meta description' }],
  };
  const result = aggregatePageAudits([
    { url: 'https://example.com/', findings: [placeholder, seo], goodMarks: [{ title: 'Primary heading detected', note: 'Visible H1 found.' }] },
    { url: 'https://example.com/about', findings: [placeholder], goodMarks: [{ title: 'Primary heading detected', note: 'Visible H1 found.' }] },
  ]);
  const repeated = result.findings.find(f => f.id === 'copy-placeholder');
  assert.equal(repeated?.affectedPages, 2);
  assert.deepEqual(repeated?.sampleUrls, ['https://example.com/', 'https://example.com/about']);
  assert.equal(result.findings.reduce((sum, finding) => sum + finding.points, 0), 8);
  assert.equal(result.goodMarks[0].affectedPages, 2);
});

test('crawler uses rendered HTML for link discovery and reports render coverage', async () => {
  const fixtures: Record<string, string> = {
    'https://example.com/robots.txt': 'User-agent: *\nAllow: /',
    'https://example.com/': '<html><body><div id="__next"></div><script src="/app.js"></script></body></html>',
    'https://example.com/about': '<html><body><h1>About</h1><p>Static page content.</p></body></html>',
  };
  const requested: string[] = [];
  const fakeFetch = async (url: string) => {
    requested.push(url);
    if (!(url in fixtures)) throw new Error('Fetch returned 404.');
    return { url, html: fixtures[url], headers: { 'content-type': 'text/html' } };
  };
  const result = await crawlWebsite('https://example.com/', {
    maxPages: 5,
    maxDepth: 1,
    concurrency: 1,
    renderPage: async (url, html) => url.endsWith('/')
      ? {
          html: '<html><head><title>Hydrated home page</title></head><body><h1>Hydrated home page</h1><a href="/about">About</a></body></html>',
          attempted: true,
          rendered: true,
        }
      : { html, attempted: false, rendered: false },
  }, fakeFetch);
  assert.ok(requested.includes('https://example.com/about'), 'links added by JavaScript rendering should be crawled');
  assert.equal(result.pages.find(page => page.url === 'https://example.com/')?.rendered, true);
  assert.equal(result.pages.find(page => page.url === 'https://example.com/')?.title, 'Hydrated home page');
  assert.deepEqual(result.rendering, { enabled: true, attempted: 1, rendered: 1, failed: 0, skipped: 1 });
});

test('rendered redirects become the base for relative link discovery', async () => {
  const fixtures: Record<string, string> = {
    'https://example.com/robots.txt': 'User-agent: *\nAllow: /',
    'https://example.com/': '<html><body><div id="__next"></div><script src="/app.js"></script></body></html>',
    'https://example.com/app/child': '<html><body><h1>Child</h1></body></html>',
  };
  const requested: string[] = [];
  const fakeFetch = async (url: string) => {
    requested.push(url);
    if (!(url in fixtures)) throw new Error('Fetch returned 404.');
    return { url, html: fixtures[url], headers: { 'content-type': 'text/html' } };
  };
  await crawlWebsite('https://example.com/', {
    maxPages: 3,
    maxDepth: 1,
    concurrency: 1,
    renderPage: async () => ({
      html: '<html><body><h1>Hydrated app</h1><a href="child">Child</a></body></html>',
      attempted: true,
      rendered: true,
      finalUrl: 'https://example.com/app/',
    }),
  }, fakeFetch);
  assert.ok(requested.includes('https://example.com/app/child'));
});

test('crawler rejects a rendered redirect outside the submitted host', async () => {
  const fixtures: Record<string, string> = {
    'https://example.com/robots.txt': 'User-agent: *\nAllow: /',
    'https://example.com/': '<html><body><div id="__next"></div><script src="/app.js"></script></body></html>',
  };
  const fakeFetch = async (url: string) => {
    if (!(url in fixtures)) throw new Error('Fetch returned 404.');
    return { url, html: fixtures[url], headers: { 'content-type': 'text/html' } };
  };
  const result = await crawlWebsite('https://example.com/', {
    maxPages: 2,
    maxDepth: 1,
    concurrency: 1,
    renderPage: async () => ({
      html: '<html><body><h1>Off-host content</h1><a href="https://evil.example/">Exit</a></body></html>',
      attempted: true,
      rendered: true,
      finalUrl: 'https://evil.example/',
    }),
  }, fakeFetch);
  assert.equal(result.rendering.rendered, 0);
  assert.equal(result.rendering.failed, 1);
  assert.equal(result.pages[0]?.rendered, false);
});
