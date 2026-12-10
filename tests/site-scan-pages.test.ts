import assert from 'node:assert/strict';
import test from 'node:test';
import { buildSiteScanPageRows } from '../lib/site/scan-pages';
import type { CrawlResult } from '../lib/site/crawl';
import type { SiteScanReport } from '../lib/site/contracts';

const crawl = {
  pages: [
    { url: 'https://example.com/', depth: 0, status: 'failed', error: 'Transient error', linksFound: 0 },
    { url: 'https://example.com/about', depth: 1, status: 'scanned', title: 'About', linksFound: 2 },
    { url: 'https://example.com/', depth: 0, status: 'scanned', title: 'Home', linksFound: 3 },
  ],
} as CrawlResult;

const report = {
  pageAudits: [
    {
      url: 'https://example.com/',
      findings: [{ id: 'seo-title' }],
      goodMarks: [{ title: 'Heading found' }],
    },
    {
      url: 'https://example.com/about',
      findings: [{ id: 'seo-description' }],
      goodMarks: [],
    },
  ],
} as SiteScanReport;

test('site scan page rows preserve evidence and normalize optional fields', () => {
  const rows = buildSiteScanPageRows(crawl, report);
  assert.equal(rows.length, 2);
  assert.deepEqual(rows[0], {
    page_url: 'https://example.com/',
    depth: 0,
    status: 'scanned',
    title: 'Home',
    error: null,
    links_found: 3,
    findings: [{ id: 'seo-title' }],
    good_marks: [{ title: 'Heading found' }],
  });
  assert.deepEqual(rows[1], {
    page_url: 'https://example.com/about',
    depth: 1,
    status: 'scanned',
    title: 'About',
    error: null,
    links_found: 2,
    findings: [{ id: 'seo-description' }],
    good_marks: [],
  });
});

test('site scan page rows retain non-scanned pages when no scanned duplicate exists', () => {
  const result = buildSiteScanPageRows({
    ...crawl,
    pages: [crawl.pages[0]],
  }, { ...report, pageAudits: [] });
  assert.equal(result.length, 1);
  assert.equal(result[0].status, 'failed');
  assert.equal(result[0].error, 'Transient error');
  assert.deepEqual(result[0].findings, []);
});
