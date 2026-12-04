import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createSafeBrowserRenderer,
  getBoundedRenderDeadline,
  isJavascriptShell,
} from '../lib/site/render';
import { isAllowedBrowserRequest } from '../lib/site/robots';
import { getBrowserRendererConfig } from '../lib/env';

const shell = '<html><body><div id="__next"></div><script src="/bundle.js"></script></body></html>';
const renderedHtml = '<html><body><main><h1>Rendered application content</h1><p>Useful visible text.</p></main></body></html>';
const sessionId = '123e4567-e89b-42d3-a456-426614174000';

function withRendererEnv<T>(fn: () => Promise<T>): Promise<T> {
  const previousUrl = process.env.BROWSER_RENDERER_URL;
  const previousToken = process.env.BROWSER_RENDERER_TOKEN;
  process.env.BROWSER_RENDERER_URL = 'https://renderer.example.net';
  process.env.BROWSER_RENDERER_TOKEN = 'r'.repeat(48);
  return fn().finally(() => {
    if (previousUrl === undefined) delete process.env.BROWSER_RENDERER_URL;
    else process.env.BROWSER_RENDERER_URL = previousUrl;
    if (previousToken === undefined) delete process.env.BROWSER_RENDERER_TOKEN;
    else process.env.BROWSER_RENDERER_TOKEN = previousToken;
  });
}


test('isolated renderer config requires HTTPS and a strong bearer token', () => {
  assert.equal(getBrowserRendererConfig({}), null);
  assert.equal(getBrowserRendererConfig({
    BROWSER_RENDERER_URL: 'https://renderer.example.net',
    BROWSER_RENDERER_TOKEN: 'r'.repeat(48),
  })?.baseUrl, 'https://renderer.example.net');
  assert.throws(() => getBrowserRendererConfig({
    BROWSER_RENDERER_URL: 'http://renderer.example.net',
    BROWSER_RENDERER_TOKEN: 'r'.repeat(48),
  }), /HTTPS/);
  assert.throws(() => getBrowserRendererConfig({
    BROWSER_RENDERER_URL: 'https://renderer.example.net',
    BROWSER_RENDERER_TOKEN: 'short',
  }), /32/);
  assert.throws(() => getBrowserRendererConfig({
    BROWSER_RENDERER_URL: 'https://user:pass@renderer.example.net',
    BROWSER_RENDERER_TOKEN: 'r'.repeat(48),
  }), /HTTPS/);
});

test('JavaScript shell detection targets empty app roots with scripts', () => {
  assert.equal(isJavascriptShell(shell), true);
  assert.equal(isJavascriptShell('<html><body><h1>Product</h1><p>This page has meaningful static content already.</p></body></html>'), false);
  assert.equal(isJavascriptShell('<html><body><div id="root"></div></body></html>'), false);
});

test('browser request guard permits only same-host safe requests and robots-allowed paths', () => {
  const robots = 'User-agent: *\nDisallow: /private';
  assert.equal(isAllowedBrowserRequest('https://example.com/app.js', 'GET', 'example.com', robots), true);
  assert.equal(isAllowedBrowserRequest('https://example.com/private/data.json', 'GET', 'example.com', robots), false);
  assert.equal(isAllowedBrowserRequest('https://cdn.example.net/app.js', 'GET', 'example.com', robots), false);
  assert.equal(isAllowedBrowserRequest('http://127.0.0.1/admin', 'GET', 'example.com', robots), false);
  assert.equal(isAllowedBrowserRequest('http://example.com:8080/app.js', 'GET', 'example.com', robots), false);
  assert.equal(isAllowedBrowserRequest('https://example.com/api/update', 'POST', 'example.com', robots), false);
  assert.equal(isAllowedBrowserRequest('data:image/png;base64,abc', 'GET', 'example.com', robots), true);
});

test('render deadline is capped by the crawler deadline, including queued work', () => {
  assert.equal(getBoundedRenderDeadline(1_000, 7_000, 5_000), 5_000);
  assert.equal(getBoundedRenderDeadline(1_000, 7_000, 20_000), 8_000);
  assert.equal(getBoundedRenderDeadline(9_000, 7_000, 8_500, 8_000), 8_000);
});

test('missing isolated renderer configuration keeps JavaScript pages on static HTML', async () => {
  const oldUrl = process.env.BROWSER_RENDERER_URL;
  const oldToken = process.env.BROWSER_RENDERER_TOKEN;
  delete process.env.BROWSER_RENDERER_URL;
  delete process.env.BROWSER_RENDERER_TOKEN;
  try {
    const renderer = createSafeBrowserRenderer('https://example.com/');
    assert.equal(renderer.enabled, false);
    const result = await renderer.renderPage('https://example.com/', shell, 'User-agent: *\nAllow: /', Date.now() + 6_000);
    assert.equal(result.attempted, false);
    assert.equal(result.rendered, false);
  } finally {
    if (oldUrl === undefined) delete process.env.BROWSER_RENDERER_URL;
    else process.env.BROWSER_RENDERER_URL = oldUrl;
    if (oldToken === undefined) delete process.env.BROWSER_RENDERER_TOKEN;
    else process.env.BROWSER_RENDERER_TOKEN = oldToken;
  }
});

test('configured isolated renderer sends a DNS-pinned request and closes its scan session', async () => withRendererEnv(async () => {
  const calls: Array<{ url: string; body: Record<string, unknown> }> = [];
  const renderer = createSafeBrowserRenderer('https://example.com/', { maxDurationMs: 7_000 }, {
    createSessionId: () => sessionId,
    async resolveAddress(host) {
      assert.equal(host, 'example.com');
      return { address: '93.184.216.34', family: 4 };
    },
    async fetcher(input, init) {
      const url = String(input);
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      calls.push({ url, body });
      if (url.endsWith('/render')) {
        return Response.json({ ok: true, html: renderedHtml, finalUrl: 'https://example.com/' });
      }
      return Response.json({ ok: true });
    },
  });
  assert.equal(renderer.enabled, true);
  const result = await renderer.renderPage('https://example.com/', shell, 'User-agent: *\nAllow: /', Date.now() + 6_000);
  assert.equal(result.rendered, true, result.error);
  assert.equal(result.html, renderedHtml);
  await renderer.close();
  assert.deepEqual(calls.map(call => call.url), [
    'https://renderer.example.net/render',
    'https://renderer.example.net/close',
  ]);
  assert.equal(calls[0].body.pinnedAddress, '93.184.216.34');
  assert.equal(calls[0].body.host, 'example.com');
  assert.equal(calls[0].body.sessionId, sessionId);
  assert.equal(calls[1].body.sessionId, sessionId);
}));

test('renderer rejects DNS changes between pages in one scan', async () => withRendererEnv(async () => {
  let resolutions = 0;
  let renderCalls = 0;
  const renderer = createSafeBrowserRenderer('https://example.com/', {}, {
    createSessionId: () => sessionId,
    async resolveAddress() {
      resolutions++;
      return { address: resolutions === 1 ? '93.184.216.34' : '1.1.1.1', family: 4 };
    },
    async fetcher() {
      renderCalls++;
      return Response.json({ ok: true, html: renderedHtml, finalUrl: 'https://example.com/' });
    },
  });
  const first = await renderer.renderPage('https://example.com/', shell, 'User-agent: *\nAllow: /', Date.now() + 6_000);
  const second = await renderer.renderPage('https://example.com/next', shell, 'User-agent: *\nAllow: /', Date.now() + 6_000);
  assert.equal(first.rendered, true);
  assert.equal(second.rendered, false);
  assert.match(second.error ?? '', /DNS changed/);
  assert.equal(renderCalls, 1);
  await renderer.close();
}));

test('renderer rejects oversized and cross-host render results', async () => withRendererEnv(async () => {
  const renderer = createSafeBrowserRenderer('https://example.com/', {}, {
    createSessionId: () => sessionId,
    async resolveAddress() { return { address: '93.184.216.34', family: 4 }; },
    async fetcher() {
      return Response.json({ ok: true, html: 'x'.repeat(600_001), finalUrl: 'https://example.com/' });
    },
  });
  const oversized = await renderer.renderPage('https://example.com/', shell, 'User-agent: *\nAllow: /', Date.now() + 6_000);
  assert.equal(oversized.rendered, false);
  assert.match(oversized.error ?? '', /oversized/);
  await renderer.close();

  let calls = 0;
  const crossHost = createSafeBrowserRenderer('https://example.com/', {}, {
    createSessionId: () => sessionId,
    async resolveAddress() { return { address: '93.184.216.34', family: 4 }; },
    async fetcher() { calls++; return Response.json({ ok: true, html: renderedHtml, finalUrl: 'https://other.example/' }); },
  });
  const escaped = await crossHost.renderPage('https://example.com/', shell, 'User-agent: *\nAllow: /', Date.now() + 6_000);
  assert.equal(escaped.rendered, false);
  assert.match(escaped.error ?? '', /same-host/);
  assert.equal(calls, 1);
  await crossHost.close();
}));
