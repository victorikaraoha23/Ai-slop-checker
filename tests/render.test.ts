import assert from "node:assert/strict";
import test from "node:test";
import { getCloudflareBrowserRunConfig } from "../lib/env";
import {
  createSafeBrowserRenderer,
  getBoundedRenderDeadline,
  isJavascriptShell,
  runBeforeDeadline,
  serializePageHtmlWithinLimit,
} from "../lib/site/render";
import { isAllowedBrowserRequest } from "../lib/site/robots";

test("JavaScript shell detection targets empty app roots with scripts", () => {
  assert.equal(
    isJavascriptShell(
      '<html><body><div id="__next"></div><script src="/bundle.js"></script></body></html>',
    ),
    true,
  );
  assert.equal(
    isJavascriptShell(
      "<html><body><h1>Product</h1><p>This page has meaningful static content already.</p></body></html>",
    ),
    false,
  );
  assert.equal(
    isJavascriptShell('<html><body><div id="root"></div></body></html>'),
    false,
  );
});

test("browser network guard permits only same-host safe requests and robots-allowed paths", () => {
  const host = "example.com";
  const robots = "User-agent: *\nDisallow: /private";
  assert.equal(
    isAllowedBrowserRequest("https://example.com/app.js", "GET", host, robots),
    true,
  );
  assert.equal(
    isAllowedBrowserRequest(
      "https://example.com/private/data.json",
      "GET",
      host,
      robots,
    ),
    false,
  );
  assert.equal(
    isAllowedBrowserRequest(
      "https://cdn.example.net/app.js",
      "GET",
      host,
      robots,
    ),
    false,
  );
  assert.equal(
    isAllowedBrowserRequest("http://127.0.0.1/admin", "GET", host, robots),
    false,
  );
  assert.equal(
    isAllowedBrowserRequest(
      "http://example.com:8080/app.js",
      "GET",
      host,
      robots,
    ),
    false,
  );
  assert.equal(
    isAllowedBrowserRequest(
      "https://example.com/api/update",
      "POST",
      host,
      robots,
    ),
    false,
  );
  assert.equal(
    isAllowedBrowserRequest("data:image/png;base64,abc", "GET", host, robots),
    true,
  );
});

test("missing Browser Run configuration keeps JavaScript pages on static HTML", async () => {
  const renderer = createSafeBrowserRenderer("https://example.com/");
  assert.equal(renderer.enabled, false);
  const result = await renderer.renderPage(
    "https://example.com/",
    '<html><body><div id="__next"></div><script src="/bundle.js"></script></body></html>',
    "User-agent: *\nAllow: /",
  );
  assert.equal(result.attempted, false);
  assert.equal(result.rendered, false);
});

test("Browser Run config requires a valid account ID and API token", () => {
  assert.equal(getCloudflareBrowserRunConfig({}), null);
  assert.equal(
    getCloudflareBrowserRunConfig({
      CLOUDFLARE_ACCOUNT_ID: "a".repeat(32),
      CLOUDFLARE_API_TOKEN: "t".repeat(48),
    })?.accountId,
    "a".repeat(32),
  );
  assert.throws(
    () =>
      getCloudflareBrowserRunConfig({
        CLOUDFLARE_ACCOUNT_ID: "not-an-account-id",
        CLOUDFLARE_API_TOKEN: "t".repeat(48),
      }),
    /account ID/,
  );
  assert.throws(
    () =>
      getCloudflareBrowserRunConfig({
        CLOUDFLARE_ACCOUNT_ID: "a".repeat(32),
        CLOUDFLARE_API_TOKEN: "short",
      }),
    /API token/,
  );
});

test("render deadline is capped by the crawler deadline, including queued work", () => {
  assert.equal(getBoundedRenderDeadline(1_000, 7_000, 5_000), 5_000);
  assert.equal(getBoundedRenderDeadline(1_000, 7_000, 20_000), 8_000);
  assert.equal(getBoundedRenderDeadline(9_000, 7_000, 8_500, 8_000), 8_000);
});

test("HTML serialization enforces the byte limit inside the browser evaluation", async () => {
  let receivedLimit = 0;
  const page = {
    async evaluate<T>(
      _fn: (limit: number) => T | Promise<T>,
      limit: number,
    ): Promise<T> {
      receivedLimit = limit;
      return (
        new TextEncoder().encode("<main>hello</main>").byteLength <= limit
          ? "<main>hello</main>"
          : null
      ) as T;
    },
  };
  assert.equal(
    await serializePageHtmlWithinLimit(page as never, 32),
    "<main>hello</main>",
  );
  assert.equal(receivedLimit, 32);
  await assert.rejects(
    () => serializePageHtmlWithinLimit(page as never, 4),
    /page limit/,
  );
});

test("browser operations are rejected when their promise exceeds the scan deadline", async () => {
  await assert.rejects(
    () =>
      runBeforeDeadline(
        new Promise<void>(() => undefined),
        Date.now() + 20,
        "Mock browser operation",
      ),
    /rendering time budget/,
  );
});

test("browser operations do not wait when the deadline has already elapsed", async () => {
  await assert.rejects(
    () =>
      runBeforeDeadline(
        Promise.resolve("late"),
        Date.now() - 1,
        "Mock browser operation",
      ),
    /rendering time budget/,
  );
});

test("configured Browser Run renders a page and closes its browser session", async () => {
  const previousAccount = process.env.CLOUDFLARE_ACCOUNT_ID;
  const previousToken = process.env.CLOUDFLARE_API_TOKEN;
  process.env.CLOUDFLARE_ACCOUNT_ID = "a".repeat(32);
  process.env.CLOUDFLARE_API_TOKEN = "t".repeat(48);
  const calls: string[] = [];
  const sessionId = "123e4567-e89b-42d3-a456-426614174000";
  const html =
    "<html><body><main><h1>Rendered application content</h1><p>Useful visible text.</p></main></body></html>";
  const page = {
    setDefaultNavigationTimeout() {},
    setDefaultTimeout() {},
    on() {},
    async goto() {
      return { status: () => 200 };
    },
    async waitForLoadState() {},
    url: () => "https://example.com/",
    async evaluate<T>(fn: (limit: number) => T | Promise<T>): Promise<T> {
      void fn;
      return html as T;
    },
  };
  const context = {
    async addInitScript() {},
    async route() {},
    routeWebSocket() {},
    async newPage() {
      return page;
    },
    async close() {
      calls.push("context-close");
    },
  };
  const browser = {
    isConnected: () => true,
    async newContext() {
      return context;
    },
    async close() {
      calls.push("browser-close");
    },
  };
  try {
    const renderer = createSafeBrowserRenderer(
      "https://example.com/",
      {},
      {
        async createSession(accountId, token, host) {
          assert.equal(accountId, "a".repeat(32));
          assert.equal(token, "t".repeat(48));
          assert.equal(host, "example.com");
          calls.push("session-create");
          return {
            sessionId,
            webSocketDebuggerUrl: `wss://api.cloudflare.com/client/v4/accounts/${accountId}/browser-rendering/devtools/browser/${sessionId}`,
          };
        },
        async closeSession(_accountId, _token, id) {
          assert.equal(id, sessionId);
          calls.push("session-close");
        },
        async connectOverCDP() {
          calls.push("cdp-connect");
          return browser as never;
        },
        async resolveAddress() {
          return { address: "93.184.216.34", family: 4 };
        },
      },
    );
    const result = await renderer.renderPage(
      "https://example.com/",
      '<html><body><div id="__next"></div><script src="/app.js"></script></body></html>',
      "User-agent: *\nAllow: /",
      Date.now() + 6_000,
    );
    assert.equal(result.rendered, true);
    assert.equal(result.html, html);
    await renderer.close();
    assert.deepEqual(calls, [
      "session-create",
      "cdp-connect",
      "context-close",
      "browser-close",
      "session-close",
    ]);
  } finally {
    if (previousAccount === undefined) delete process.env.CLOUDFLARE_ACCOUNT_ID;
    else process.env.CLOUDFLARE_ACCOUNT_ID = previousAccount;
    if (previousToken === undefined) delete process.env.CLOUDFLARE_API_TOKEN;
    else process.env.CLOUDFLARE_API_TOKEN = previousToken;
  }
});

test("configured Browser Run closes a created session when CDP connection fails", async () => {
  const previousAccount = process.env.CLOUDFLARE_ACCOUNT_ID;
  const previousToken = process.env.CLOUDFLARE_API_TOKEN;
  process.env.CLOUDFLARE_ACCOUNT_ID = "b".repeat(32);
  process.env.CLOUDFLARE_API_TOKEN = "u".repeat(48);
  const calls: string[] = [];
  const sessionId = "123e4567-e89b-42d3-a456-426614174000";
  try {
    const renderer = createSafeBrowserRenderer(
      "https://example.com/",
      {},
      {
        async createSession() {
          calls.push("session-create");
          return {
            sessionId,
            webSocketDebuggerUrl: `wss://api.cloudflare.com/client/v4/accounts/${"b".repeat(32)}/browser-rendering/devtools/browser/${sessionId}`,
          };
        },
        async closeSession(_accountId, _token, id) {
          assert.equal(id, sessionId);
          calls.push("session-close");
        },
        async connectOverCDP() {
          calls.push("cdp-connect");
          throw new Error("mock CDP failure");
        },
        async resolveAddress() {
          return { address: "93.184.216.34", family: 4 };
        },
      },
    );
    const result = await renderer.renderPage(
      "https://example.com/",
      '<html><body><div id="__next"></div><script src="/app.js"></script></body></html>',
      "User-agent: *\nAllow: /",
      Date.now() + 6_000,
    );
    assert.equal(result.rendered, false);
    assert.match(result.error ?? "", /mock CDP failure/);
    await renderer.close();
    assert.deepEqual(calls, ["session-create", "cdp-connect", "session-close"]);
  } finally {
    if (previousAccount === undefined) delete process.env.CLOUDFLARE_ACCOUNT_ID;
    else process.env.CLOUDFLARE_ACCOUNT_ID = previousAccount;
    if (previousToken === undefined) delete process.env.CLOUDFLARE_API_TOKEN;
    else process.env.CLOUDFLARE_API_TOKEN = previousToken;
  }
});
