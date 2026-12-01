import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizePageUrl, resolveCrawlLimits } from '../lib/site/crawl';

test('crawler URL normalization enforces same-host HTTP(S) boundaries', () => {
  const base = new URL('https://example.com/start');
  assert.equal(normalizePageUrl('/about#team', base)?.toString(), 'https://example.com/about');
  assert.equal(normalizePageUrl('https://example.com/about/', base)?.toString(), 'https://example.com/about');
  assert.equal(normalizePageUrl('https://attacker.example/collect', base), null);
  assert.equal(normalizePageUrl('http://example.com:8080/', base), null);
  assert.equal(normalizePageUrl('javascript:alert(1)', base), null);
  assert.equal(normalizePageUrl('https://user:pass@example.com/', base), null);
});

test('crawler limits clamp to finite hard ceilings', () => {
  assert.deepEqual(resolveCrawlLimits({ maxPages: 9999, maxDepth: 9999, concurrency: 9999 }),
    { maxPages: 50, maxDepth: 5, concurrency: 4 });
  assert.deepEqual(resolveCrawlLimits({ maxPages: -1, maxDepth: -1, concurrency: 0 }),
    { maxPages: 1, maxDepth: 0, concurrency: 1 });
  assert.deepEqual(resolveCrawlLimits({ maxPages: Number.NaN }),
    { maxPages: 30, maxDepth: 3, concurrency: 3 });
});
