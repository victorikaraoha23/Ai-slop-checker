import assert from 'node:assert/strict';
import test from 'node:test';
import { getCloudflareBrowserRunConfig } from '../lib/env';
import { createSafeBrowserRenderer, getBoundedRenderDeadline, isJavascriptShell } from '../lib/site/render';
import { isAllowedBrowserRequest } from '../lib/site/robots';

test('JavaScript shell detection targets empty app roots with scripts', () => {
  assert.equal(isJavascriptShell('<html><body><div id="__next"></div><script src="/bundle.js"></script></body></html>'), true);
  assert.equal(isJavascriptShell('<html><body><h1>Product</h1><p>This page has meaningful static content already.</p></body></html>'), false);
  assert.equal(isJavascriptShell('<html><body><div id="root"></div></body></html>'), false);
});

test('browser network guard permits only same-host safe requests and robots-allowed paths', () => {
  const host = 'example.com';
  const robots = 'User-agent: *\nDisallow: /private';
  assert.equal(isAllowedBrowserRequest('https://example.com/app.js', 'GET', host, robots), true);
  assert.equal(isAllowedBrowserRequest('https://example.com/private/data.json', 'GET', host, robots), false);
  assert.equal(isAllowedBrowserRequest('https://cdn.example.net/app.js', 'GET', host, robots), false);
  assert.equal(isAllowedBrowserRequest('http://127.0.0.1/admin', 'GET', host, robots), false);
  assert.equal(isAllowedBrowserRequest('http://example.com:8080/app.js', 'GET', host, robots), false);
  assert.equal(isAllowedBrowserRequest('https://example.com/api/update', 'POST', host, robots), false);
  assert.equal(isAllowedBrowserRequest('data:image/png;base64,abc', 'GET', host, robots), true);
});

test('missing Browser Run configuration keeps JavaScript pages on static HTML', async () => {
  const renderer = createSafeBrowserRenderer('https://example.com/');
  assert.equal(renderer.enabled, false);
  const result = await renderer.renderPage('https://example.com/', '<html><body><div id="__next"></div><script src="/bundle.js"></script></body></html>', 'User-agent: *\nAllow: /');
  assert.equal(result.attempted, false);
  assert.equal(result.rendered, false);
});

test('Browser Run config requires a valid account ID and API token', () => {
  assert.equal(getCloudflareBrowserRunConfig({} as NodeJS.ProcessEnv), null);
  assert.equal(getCloudflareBrowserRunConfig({
    CLOUDFLARE_ACCOUNT_ID: 'a'.repeat(32), CLOUDFLARE_API_TOKEN: 't'.repeat(48),
  } as NodeJS.ProcessEnv)?.accountId, 'a'.repeat(32));
  assert.throws(() => getCloudflareBrowserRunConfig({
    CLOUDFLARE_ACCOUNT_ID: 'not-an-account-id', CLOUDFLARE_API_TOKEN: 't'.repeat(48),
  } as NodeJS.ProcessEnv), /account ID/);
  assert.throws(() => getCloudflareBrowserRunConfig({
    CLOUDFLARE_ACCOUNT_ID: 'a'.repeat(32), CLOUDFLARE_API_TOKEN: 'short',
  } as NodeJS.ProcessEnv), /API token/);
});

test('render deadline is capped by the crawler deadline, including queued work', () => {
  assert.equal(getBoundedRenderDeadline(1_000, 7_000, 5_000), 5_000);
  assert.equal(getBoundedRenderDeadline(1_000, 7_000, 20_000), 8_000);
  assert.equal(getBoundedRenderDeadline(9_000, 7_000, 8_500, 8_000), 8_000);
});
