import assert from 'node:assert/strict';
import test from 'node:test';
import { aggregatePageAudits } from '../lib/site/report';
import type { Finding, GoodMark } from '../lib/types';

const finding: Finding = {
  id: 'seo-desc',
  category: 'layout',
  title: 'SEO: Add a page description',
  points: 0,
  roast: 'Search snippets could use a deliberate summary.',
  note: 'No non-empty description was found.',
  evidence: [{ label: 'Missing description' }],
};

const goodMark: GoodMark = {
  title: 'Primary heading detected',
  note: 'A visible primary heading was found.',
};

test('page prevalence counts distinct pages, not duplicate detector records', () => {
  const result = aggregatePageAudits([
    { url: 'https://example.com/', findings: [finding, finding], goodMarks: [goodMark, goodMark] },
    { url: 'https://example.com/about', findings: [finding], goodMarks: [goodMark] },
  ]);

  assert.equal(result.findings.length, 1);
  assert.equal(result.findings[0]?.affectedPages, 2);
  assert.deepEqual(result.findings[0]?.sampleUrls, [
    'https://example.com/',
    'https://example.com/about',
  ]);
  assert.equal(result.goodMarks.length, 1);
  assert.equal(result.goodMarks[0]?.affectedPages, 2);
});

test('page prevalence retains at most three sample URLs', () => {
  const result = aggregatePageAudits(
    [1, 2, 3, 4].map((n) => ({
      url: `https://example.com/page-${n}`,
      findings: [finding],
      goodMarks: [],
    })),
  );

  assert.equal(result.findings[0]?.affectedPages, 4);
  assert.equal(result.findings[0]?.sampleUrls.length, 3);
});
