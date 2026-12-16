import assert from 'node:assert/strict';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { getBrowserlessConfig } from '../lib/env';
import { createSafeBrowserRenderer } from '../lib/site/render';
import {
  getBoundedRenderDeadline,
  isJavascriptShell,
  runBeforeDeadline,
  serializePageHtmlWithinLimit,
} from '../lib/site/render-utils';
import { isAllowedBrowserRequest } from '../lib/site/robots';

test('JavaScript shell detection targets empty app roots with scripts', () => {
  assert.equal(
    isJavascriptShell(
      '<html><body><div id="__next"></div><script src="/bundle.js"></script></body></html>',
    ),
    true,
  );
  assert.equal(
    isJavascriptShell(
      '<html><body><h1>Product</h1><p>This page has meaningful static content already.</p></body></html>',
    ),
    false,
  );
  assert.equal(
    isJavascriptShell('<html><body><div id="root"></div></body></html>'),
    false,
  );
});

test('browser network guard permits only same-host safe requests and robots-allowed paths', () => {
  const host = 'example.com';
  const robots = 'User-agent: *\nDisallow: /private';
  assert.equal(
    isAllowedBrowserRequest('https://example.com/app.js', 'GET', host, robots),
    true,
  );
  assert.equal(
    isAllowedBrowserRequest(
      'https://example.com/private/data.json',
      'GET',
      host,
      robots,
    ),
    false,
  );
  assert.equal(
    isAllowedBrowserRequest(
      'https://cdn.example.net/app.js',
      'GET',
      host,
      robots,
    ),
    false,
  );
  assert.equal(
    isAllowedBrowserRequest('http://127.0.0.1/admin', 'GET', host, robots),
    false,
  );
  assert.equal(
    isAllowedBrowserRequest(
      'http://example.com:8080/app.js',
      'GET',
      host,
      robots,
    ),
    false,
  );
  assert.equal(
    isAllowedBrowserRequest(
      'https://example.com/api/update',
      'POST',
      host,
      robots,
    ),
    false,
  );
  assert.equal(
    isAllowedBrowserRequest('data:image/png;base64,abc', 'GET', host, robots),
    true,
  );
  assert.equal(
    isAllowedBrowserRequest(
      'https://[2606:4700:4700::1111]/asset.js',
      'GET',
      '[2606:4700:4700::1111]',
      robots,
    ),
    true,
    'equivalent bracketed IPv6 hostnames should match',
  );
  assert.equal(
    isAllowedBrowserRequest(
      'https://[2606:4700:4700::1111]/asset.js',
      'GET',
      '[2606:4700:4700::1001]',
      robots,
    ),
    false,
    'different IPv6 hosts must remain blocked',
  );
});

test('missing Browserless configuration keeps JavaScript pages on static HTML', async () => {
  const renderer = createSafeBrowserRenderer('https://example.com/');
  assert.equal(renderer.enabled, false);
  const result = await renderer.renderPage(
    'https://example.com/',
    '<html><body><div id="__next"></div><script src="/bundle.js"></script></body></html>',
    'User-agent: *\nAllow: /',
  );
  assert.equal(result.attempted, false);
  assert.equal(result.rendered, false);
});

test('Browserless config validates token and region', () => {
  assert.equal(getBrowserlessConfig({}), null);
  assert.equal(
    getBrowserlessConfig({ BROWSERLESS_TOKEN: 'x'.repeat(32) }),
    null,
    'a token alone must not enable remote rendering without socket-level DNS pinning',
  );
  assert.deepEqual(
    getBrowserlessConfig({ BROWSERLESS_ALLOW_UNPINNED_EGRESS: 'true', BROWSERLESS_TOKEN: 'x'.repeat(32) }),
    {
      token: 'x'.repeat(32),
      region: 'london',
      endpoint: 'production-lon.browserless.io',
    },
  );
  assert.equal(
    getBrowserlessConfig({
      BROWSERLESS_ALLOW_UNPINNED_EGRESS: 'true',
      BROWSERLESS_TOKEN: 'x'.repeat(32),
      BROWSERLESS_REGION: 'amsterdam',
    })?.endpoint,
    'production-ams.browserless.io',
  );
  assert.throws(
    () => getBrowserlessConfig({ BROWSERLESS_ALLOW_UNPINNED_EGRESS: 'true', BROWSERLESS_TOKEN: 'short' }),
    /BROWSERLESS_TOKEN/,
  );
  assert.throws(
    () => getBrowserlessConfig({
      BROWSERLESS_ALLOW_UNPINNED_EGRESS: 'true',
      BROWSERLESS_TOKEN: 'x'.repeat(32),
      BROWSERLESS_REGION: 'unknown',
    }),
    /BROWSERLESS_REGION/,
  );
  assert.throws(
    () => getBrowserlessConfig({
      BROWSERLESS_ALLOW_UNPINNED_EGRESS: 'true',
      BROWSERLESS_TOKEN: 'x'.repeat(32),
      BROWSERLESS_REGION: 'constructor',
    }),
    /BROWSERLESS_REGION/,
  );
});

test('render deadline is capped by the crawler deadline, including queued work', () => {
  assert.equal(getBoundedRenderDeadline(1_000, 7_000, 5_000), 5_000);
  assert.equal(getBoundedRenderDeadline(1_000, 7_000, 20_000), 8_000);
  assert.equal(getBoundedRenderDeadline(9_000, 7_000, 8_500, 8_000), 8_000);
});

test('HTML serialization executes the browser callback and enforces UTF-8 byte limits', async () => {
  let receivedLimit = 0;
  let currentHtml = '<main>é🙂</main>';
  const page = {
    async evaluate<T>(
      fn: (limit: number) => T | Promise<T>,
      limit: number,
    ): Promise<T> {
      receivedLimit = limit;
      return runInNewContext('(' + fn.toString() + ')(limit)', {
        limit,
        document: {
          documentElement: {
            nodeType: 1,
            tagName: 'MAIN',
            attributes: [],
            nodeValue: null,
            outerHTML: currentHtml,
          },
          createTreeWalker() {
            let visited = false;
            return {
              nextNode() {
                if (visited) return null;
                visited = true;
                return { nodeType: 3, nodeValue: 'é🙂' };
              },
            };
          },
        },
        window: {
          __aiSlopUtf8ByteLength: (value: string) =>
            Buffer.byteLength(value, 'utf8'),
        },
      }) as T;
    },
  };
  const conservativeUtf8Limit =
    128 +
    Buffer.byteLength('MAIN', 'utf8') +
    16 +
    Buffer.byteLength('é🙂', 'utf8') * 6;
  assert.equal(
    await serializePageHtmlWithinLimit(page as never, conservativeUtf8Limit),
    currentHtml,
  );
  assert.equal(receivedLimit, conservativeUtf8Limit);
  await assert.rejects(
    () =>
      serializePageHtmlWithinLimit(page as never, conservativeUtf8Limit - 1),
    /page limit/,
  );
  currentHtml = '<main>' + 'x'.repeat(100) + '</main>';
  await assert.rejects(
    () => serializePageHtmlWithinLimit(page as never, 32),
    /page limit/,
  );
  const tamperedPage = {
    async evaluate<T>(_fn: (limit: number) => T | Promise<T>): Promise<T> {
      void _fn;
      return ('<main>' + 'x'.repeat(100) + '</main>') as T;
    },
  };
  await assert.rejects(
    () => serializePageHtmlWithinLimit(tamperedPage as never, 32),
    /page limit/,
  );
});

test('browser operations are rejected when their promise exceeds the scan deadline', async () => {
  await assert.rejects(
    () =>
      runBeforeDeadline(
        () => new Promise<void>(() => undefined),
        Date.now() + 20,
        'Mock browser operation',
      ),
    /rendering time budget/,
  );
});

test('browser operations do not start when the deadline has already elapsed', async () => {
  let started = false;
  await assert.rejects(
    () =>
      runBeforeDeadline(
        () => {
          started = true;
          return Promise.resolve('late');
        },
        Date.now() - 1,
        'Mock browser operation',
      ),
    /rendering time budget/,
  );
  assert.equal(started, false);
});

test('Browserless CDP connection renders and closes the remote browser', async () => {
  const previousToken = process.env.BROWSERLESS_TOKEN;
  const previousRegion = process.env.BROWSERLESS_REGION;
  const previousUnsafeOptIn = process.env.BROWSERLESS_ALLOW_UNPINNED_EGRESS;
  process.env.BROWSERLESS_ALLOW_UNPINNED_EGRESS = 'true';
  process.env.BROWSERLESS_TOKEN = 'x'.repeat(32);
  process.env.BROWSERLESS_REGION = 'london';
  const calls: string[] = [];
  const html =
    '<html><body><main><h1>Rendered application content</h1><p>Useful visible text.</p></main></body></html>';
  const page = {
    setDefaultNavigationTimeout() {},
    setDefaultTimeout() {},
    on() {},
    async goto() { return { status: () => 200 }; },
    async waitForLoadState() {},
    url: () => 'https://example.com/',
    async evaluate<T>(fn: (limit: number) => T | Promise<T>): Promise<T> {
      void fn;
      return html as T;
    },
  };
  const context = {
    async addInitScript(fn: () => void) {
      const originalWindow = globalThis.window;
      Object.defineProperty(globalThis, 'window', {
        value: { TextEncoder }, configurable: true,
      });
      try { fn(); } finally {
        Object.defineProperty(globalThis, 'window', {
          value: originalWindow, configurable: true,
        });
      }
    },
    async route() {},
    routeWebSocket() {},
    async newPage() { return page; },
    async close() { calls.push('context-close'); },
  };
  const browser = {
    isConnected: () => true,
    async newContext() { return context; },
    async close() { calls.push('browser-close'); },
  };
  try {
    const renderer = createSafeBrowserRenderer(
      'https://example.com/',
      {},
      {
        connectOverCDP: (async (endpoint: string, options?: { timeout?: number }) => {
          const parsed = new URL(endpoint);
          assert.equal(parsed.hostname, 'production-lon.browserless.io');
          assert.equal(parsed.searchParams.get('token'), 'x'.repeat(32));
          assert.equal(parsed.searchParams.get('timeout'), '120000');
          assert.ok((options?.timeout ?? 0) <= 5_000);
          assert.ok((options?.timeout ?? 0) >= 4_000);
          calls.push('cdp-connect');
          return browser as never;
        }) as never,
        async resolveAddress() {
          return { address: '93.184.216.34', family: 4 };
        },
      },
    );
    const result = await renderer.renderPage(
      'https://example.com/',
      '<html><body><div id="__next"></div><script src="/app.js"></script></body></html>',
      'User-agent: *\nAllow: /',
      Date.now() + 6_000,
    );
    assert.equal(result.rendered, true, result.error);
    assert.equal(result.html, html);
    await renderer.close();
    assert.deepEqual(calls, ['cdp-connect', 'context-close', 'browser-close']);
  } finally {
    if (previousToken === undefined) delete process.env.BROWSERLESS_TOKEN;
    else process.env.BROWSERLESS_TOKEN = previousToken;
    if (previousRegion === undefined) delete process.env.BROWSERLESS_REGION;
    else process.env.BROWSERLESS_REGION = previousRegion;
    if (previousUnsafeOptIn === undefined) delete process.env.BROWSERLESS_ALLOW_UNPINNED_EGRESS;
    else process.env.BROWSERLESS_ALLOW_UNPINNED_EGRESS = previousUnsafeOptIn;
  }
});

test('Browserless connection failures retain static HTML and do not leak credentials', async () => {
  const previousToken = process.env.BROWSERLESS_TOKEN;
  const previousUnsafeOptIn = process.env.BROWSERLESS_ALLOW_UNPINNED_EGRESS;
  process.env.BROWSERLESS_ALLOW_UNPINNED_EGRESS = 'true';
  process.env.BROWSERLESS_TOKEN = 'x'.repeat(32);
  try {
    const renderer = createSafeBrowserRenderer(
      'https://example.com/',
      {},
      {
        async connectOverCDP() { throw new Error('remote connection unavailable: ' + 'x'.repeat(32)); },
        async resolveAddress() {
          return { address: '93.184.216.34', family: 4 };
        },
      },
    );
    const original =
      '<html><body><div id="__next"></div><script src="/app.js"></script></body></html>';
    const result = await renderer.renderPage(
      'https://example.com/',
      original,
      'User-agent: *\nAllow: /',
      Date.now() + 6_000,
    );
    assert.equal(result.rendered, false);
    assert.equal(result.html, original);
    assert.match(result.error ?? '', /remote connection unavailable/);
    assert.match(result.error ?? '', /\[redacted\]/);
    assert.doesNotMatch(result.error ?? '', /x{16}/);
    await renderer.close();
  } finally {
    if (previousToken === undefined) delete process.env.BROWSERLESS_TOKEN;
    else process.env.BROWSERLESS_TOKEN = previousToken;
    if (previousUnsafeOptIn === undefined) delete process.env.BROWSERLESS_ALLOW_UNPINNED_EGRESS;
    else process.env.BROWSERLESS_ALLOW_UNPINNED_EGRESS = previousUnsafeOptIn;
  }
});


test('late Browserless CDP connection is closed when renderer shutdown begins', async () => {
  const previousToken = process.env.BROWSERLESS_TOKEN;
  const previousUnsafeOptIn = process.env.BROWSERLESS_ALLOW_UNPINNED_EGRESS;
  process.env.BROWSERLESS_ALLOW_UNPINNED_EGRESS = 'true';
  process.env.BROWSERLESS_TOKEN = 'y'.repeat(32);
  let signalConnect!: () => void;
  let resolveConnect!: (browser: unknown) => void;
  const connectStarted = new Promise<void>((resolve) => { signalConnect = resolve; });
  const delayedConnect = new Promise<unknown>((resolve) => { resolveConnect = resolve; });
  const calls: string[] = [];
  const lateBrowser = {
    async close() { calls.push('browser-close'); },
  };
  try {
    const renderer = createSafeBrowserRenderer(
      'https://example.com/',
      {},
      {
        connectOverCDP: (async () => {
          signalConnect();
          return delayedConnect as never;
        }) as never,
        async resolveAddress() {
          return { address: '93.184.216.34', family: 4 };
        },
      },
    );
    const render = renderer.renderPage(
      'https://example.com/',
      '<html><body><div id="__next"></div><script src="/app.js"></script></body></html>',
      'User-agent: *\\nAllow: /',
      Date.now() + 6_000,
    );
    await connectStarted;
    const closing = renderer.close();
    resolveConnect(lateBrowser);
    const result = await render;
    await closing;
    assert.equal(result.rendered, false);
    assert.match(result.error ?? '', /shutting down/);
    assert.deepEqual(calls, ['browser-close']);
  } finally {
    if (previousToken === undefined) delete process.env.BROWSERLESS_TOKEN;
    else process.env.BROWSERLESS_TOKEN = previousToken;
    if (previousUnsafeOptIn === undefined) delete process.env.BROWSERLESS_ALLOW_UNPINNED_EGRESS;
    else process.env.BROWSERLESS_ALLOW_UNPINNED_EGRESS = previousUnsafeOptIn;
  }
});
