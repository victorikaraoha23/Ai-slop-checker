import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { timingSafeEqual } from 'node:crypto';
import { chromium, type Browser, type BrowserContext, type Page } from 'playwright-core';
import { browserRequestAllowed, hostResolverRules, validateRenderInput } from './security';
import { launchBrowserWithCancellation } from './lifecycle';

const PORT = Math.max(1, Math.min(65535, Number(process.env.PORT ?? 8080)));
const TOKEN = process.env.BROWSER_RENDERER_TOKEN ?? '';
const MAX_BODY_BYTES = 300_000;
const MAX_RENDER_HTML_BYTES = 600_000;
const MAX_ACTIVE_RENDERS = 1;
const BROWSER_IDLE_TTL_MS = 60_000;

if (TOKEN.length < 32) {
  throw new Error('BROWSER_RENDERER_TOKEN must contain at least 32 characters.');
}

let activeRenders = 0;
let activeSessionId: string | null = null;
let cachedBrowser: {
  sessionId: string;
  host: string;
  pinnedAddress: string;
  browser: Browser;
  lastUsed: number;
} | null = null;

function sendJson(res: ServerResponse, status: number, value: unknown, extraHeaders: Record<string, string> = {}) {
  const body = JSON.stringify(value);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...extraHeaders,
  });
  res.end(body);
}

function authorized(req: IncomingMessage): boolean {
  const supplied = req.headers.authorization ?? '';
  const expected = 'Bearer ' + TOKEN;
  const a = Buffer.from(supplied);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

async function readBody(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const part = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += part.length;
    if (total > MAX_BODY_BYTES) throw new Error('Request body exceeds the renderer limit.');
    chunks.push(part);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

async function getBrowser(sessionId: string, host: string, pinnedAddress: string, signal: AbortSignal): Promise<Browser> {
  if (signal.aborted) throw new Error('Renderer request was cancelled.');
  if (
    cachedBrowser &&
    cachedBrowser.sessionId === sessionId &&
    cachedBrowser.host === host &&
    cachedBrowser.pinnedAddress === pinnedAddress &&
    cachedBrowser.browser.isConnected()
  ) {
    cachedBrowser.lastUsed = Date.now();
    return cachedBrowser.browser;
  }
  if (cachedBrowser) {
    const previous = cachedBrowser.browser;
    cachedBrowser = null;
    await previous.close().catch(() => undefined);
  }

  if (signal.aborted) throw new Error('Renderer request was cancelled.');
  const rules = hostResolverRules(host, pinnedAddress);
  const browser = await launchBrowserWithCancellation(() => chromium.launch({
    headless: true,
    chromiumSandbox: true,
    timeout: 2_000,
    args: [
      '--host-resolver-rules=' + rules,
      '--disable-webrtc',
      '--disable-background-networking',
    ],
    // Do not pass the renderer's bearer token or other service secrets to Chromium.
    env: {
      PATH: process.env.PATH ?? '',
      HOME: process.env.HOME ?? '/home/pwuser',
      LANG: process.env.LANG ?? 'C.UTF-8',
      PLAYWRIGHT_BROWSERS_PATH: process.env.PLAYWRIGHT_BROWSERS_PATH ?? '/ms-playwright',
      TMPDIR: '/tmp',
    },
  }), signal);
  cachedBrowser = { sessionId, host, pinnedAddress, browser, lastUsed: Date.now() };
  return browser;
}

async function renderWithBrowser(input: ReturnType<typeof validateRenderInput>, signal: AbortSignal) {
  let context: BrowserContext | null = null;
  let page: Page | null = null;
  try {
    const browser = await getBrowser(input.sessionId, input.host, input.pinnedAddress, signal);
    context = await browser.newContext({
      javaScriptEnabled: true,
      serviceWorkers: 'block',
      acceptDownloads: false,
      ignoreHTTPSErrors: false,
      viewport: { width: 1365, height: 900 },
      deviceScaleFactor: 1,
      reducedMotion: 'reduce',
    });
    await context.addInitScript(() => {
      const Encoder = window.TextEncoder;
      const encoder = new Encoder();
      const byteLength = (value: string) => encoder.encode(value).byteLength;
      Object.freeze(Encoder.prototype);
      Object.freeze(Encoder);
      Object.defineProperty(window, '__aiSlopUtf8ByteLength', {
        value: Object.freeze(byteLength),
        configurable: false,
        writable: false,
      });
      for (const api of ['RTCPeerConnection', 'webkitRTCPeerConnection', 'WebTransport']) {
        Object.defineProperty(window, api, {
          value: undefined,
          configurable: false,
          writable: false,
        });
      }
    });
    await context.route('**/*', async (route) => {
      const request = route.request();
      if (!browserRequestAllowed(request.url(), request.method(), input.host, input.robotsTxt)) {
        await route.abort('blockedbyclient');
        return;
      }
      await route.continue();
    });
    context.routeWebSocket('**/*', (socket) => socket.close());
    page = await context.newPage();
    page.setDefaultNavigationTimeout(input.timeoutMs);
    page.setDefaultTimeout(input.timeoutMs);
    page.on('dialog', (dialog) => { void dialog.dismiss().catch(() => undefined); });
    page.on('popup', (popup) => { void popup.close().catch(() => undefined); });

    const response = await page.goto(input.url, {
      waitUntil: 'domcontentloaded',
      timeout: input.timeoutMs,
    });
    if (!response || response.status() < 200 || response.status() >= 400) {
      throw new Error('Browser navigation did not return a successful page.');
    }
    await page.waitForLoadState('networkidle', { timeout: 450 }).catch(() => undefined);

    const finalUrl = new URL(page.url());
    if (
      finalUrl.hostname.toLowerCase().replace(/^\[|\]$/g, '') !== input.host ||
      !['http:', 'https:'].includes(finalUrl.protocol) ||
      finalUrl.username || finalUrl.password ||
      (finalUrl.port && finalUrl.port !== (finalUrl.protocol === 'https:' ? '443' : '80')) ||
      !browserRequestAllowed(finalUrl.toString(), 'GET', input.host, input.robotsTxt)
    ) {
      throw new Error('Rendered navigation left the permitted same-host crawl scope.');
    }

    const serialization = await page.evaluate((limit) => {
      const root = document.documentElement;
      const byteLength = (
        window as Window & { __aiSlopUtf8ByteLength?: (value: string) => number }
      ).__aiSlopUtf8ByteLength;
      if (!root) return { ok: false as const, reason: 'missing-document-root' };
      if (typeof byteLength !== 'function') return { ok: false as const, reason: 'missing-byte-counter' };

      let estimatedBytes = 0;
      let visitedNodes = 0;
      const walker = document.createTreeWalker(root, 0xffffffff);
      for (let node: Node | null = root; node; node = walker.nextNode()) {
        visitedNodes += 1;
        if (visitedNodes > 20_000) {
          return { ok: false as const, reason: 'node-limit', visitedNodes };
        }
        if (node.nodeType === 1) {
          const element = node as Element;
          estimatedBytes += 128 + byteLength(element.tagName);
          for (const attribute of Array.from(element.attributes)) {
            estimatedBytes += 16 + byteLength(attribute.name) + byteLength(attribute.value) * 6;
          }
        } else if (node.nodeValue) {
          estimatedBytes += 16 + byteLength(node.nodeValue) * 6;
        }
        if (estimatedBytes > limit) {
          return { ok: false as const, reason: 'estimated-size-limit', estimatedBytes, visitedNodes };
        }
      }
      const serialized = root.outerHTML;
      const serializedBytes = byteLength(serialized);
      if (serializedBytes > limit) {
        return { ok: false as const, reason: 'serialized-size-limit', serializedBytes, visitedNodes };
      }
      return { ok: true as const, html: serialized, serializedBytes, visitedNodes };
    }, MAX_RENDER_HTML_BYTES);
    if (!serialization.ok) {
      // Return only the reason code; never log or expose rendered page content.
      throw new Error('Rendered HTML exceeded the 600 KB page limit (' + serialization.reason + ').');
    }
    const html = serialization.html;
    if (Buffer.byteLength(html, 'utf8') > MAX_RENDER_HTML_BYTES) {
      throw new Error('Rendered HTML exceeded the 600 KB page limit (byte-validation).');
    }
    return { html, finalUrl: finalUrl.toString() };
  } finally {
    if (context) await context.close().catch(() => undefined);
    if (cachedBrowser) cachedBrowser.lastUsed = Date.now();
  }
}

async function render(input: ReturnType<typeof validateRenderInput>, signal: AbortSignal) {
  let deadlineTimer: ReturnType<typeof setTimeout> | undefined;
  let abortListener: (() => void) | undefined;
  const abortPromise = new Promise<never>((_, reject) => {
    abortListener = () => reject(new Error('Renderer request was cancelled.'));
    if (signal.aborted) abortListener();
    else signal.addEventListener('abort', abortListener, { once: true });
  });
  const deadlinePromise = new Promise<never>((_, reject) => {
    deadlineTimer = setTimeout(() => reject(new Error('Renderer exceeded its 5.5-second hard deadline.')), 5_500);
    deadlineTimer.unref();
  });
  const work = renderWithBrowser(input, signal);
  try {
    return await Promise.race([work, abortPromise, deadlinePromise]);
  } catch (error) {
    // Closing Chromium terminates stuck navigation/content calls and releases the single render slot.
    if (cachedBrowser?.sessionId === input.sessionId) {
      const browser = cachedBrowser.browser;
      cachedBrowser = null;
      await browser.close().catch(() => undefined);
    }
    // Keep ownership of the single render slot until a pending launch has either
    // completed and been closed by launchBrowserWithCancellation, or failed.
    await work.catch(() => undefined);
    throw error;
  } finally {
    if (deadlineTimer) clearTimeout(deadlineTimer);
    if (abortListener) signal.removeEventListener('abort', abortListener);
  }
}

const idleTimer = setInterval(() => {
  if (cachedBrowser && Date.now() - cachedBrowser.lastUsed > BROWSER_IDLE_TTL_MS) {
    const browser = cachedBrowser.browser;
    cachedBrowser = null;
    void browser.close().catch(() => undefined);
  }
}, 15_000);
idleTimer.unref();

process.on('SIGTERM', () => {
  if (cachedBrowser) void cachedBrowser.browser.close().catch(() => undefined);
  server.close();
});

const server = createServer(async (req, res) => {
  if (req.method === 'GET' && req.url === '/health') {
    sendJson(res, 200, { ok: true });
    return;
  }
  if (req.method !== 'POST' || !['/render', '/close'].includes(req.url ?? '')) {
    sendJson(res, 404, { ok: false, error: 'Not found.' });
    return;
  }
  if (!authorized(req)) {
    sendJson(res, 401, { ok: false, error: 'Unauthorized.' });
    return;
  }
  if (req.url === '/close') {
    try {
      const body = await readBody(req) as Record<string, unknown>;
      if (typeof body.sessionId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(body.sessionId)) {
        sendJson(res, 400, { ok: false, error: 'Invalid renderer session.' });
        return;
      }
      if (activeRenders > 0 && activeSessionId === body.sessionId) {
        sendJson(res, 409, { ok: false, error: 'Renderer session is still active.' });
        return;
      }
      if (cachedBrowser?.sessionId === body.sessionId) {
        const browser = cachedBrowser.browser;
        cachedBrowser = null;
        await browser.close().catch(() => undefined);
      }
      sendJson(res, 200, { ok: true });
    } catch {
      sendJson(res, 400, { ok: false, error: 'Invalid renderer session request.' });
    }
    return;
  }
  if (activeRenders >= MAX_ACTIVE_RENDERS) {
    sendJson(res, 429, { ok: false, error: 'Renderer is busy.' }, { 'Retry-After': '2' });
    return;
  }

  activeRenders++;
  const controller = new AbortController();
  res.on('close', () => {
    if (!res.writableEnded) controller.abort();
  });
  try {
    const input = validateRenderInput(await readBody(req));
    activeSessionId = input.sessionId;
    const result = await render(input, controller.signal);
    if (!res.destroyed) sendJson(res, 200, { ok: true, ...result });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Rendering failed.';
    const status = /request body exceeds/i.test(message) ? 413 : 400;
    if (!res.destroyed) sendJson(res, status, { ok: false, error: message.slice(0, 180) });
  } finally {
    activeRenders--;
    activeSessionId = null;
  }
});

server.requestTimeout = 6_500;
server.headersTimeout = 7_500;
server.listen(PORT, '0.0.0.0', () => {
  process.stdout.write(JSON.stringify({ event: 'renderer_ready', port: PORT }) + String.fromCharCode(10));
});
