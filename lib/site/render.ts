import {
  chromium,
  type Browser,
  type BrowserContext,
  type Page,
} from 'playwright-core';
import { extractVisibleText } from '@/lib/html';
import { getCloudflareBrowserRunConfig } from '@/lib/env';
import { resolvePublicAddress } from '@/lib/safe-fetch';
import { allowedByRobots, isAllowedBrowserRequest } from './robots';

const MAX_RENDER_PAGES = 3;
const MAX_RENDER_HTML_BYTES = 600_000;
const MAX_CONTROL_RESPONSE_BYTES = 32_000;
const DEFAULT_RENDER_BUDGET_MS = 7_000;
const MAX_PAGE_RENDER_MS = 3_200;
const BROWSER_RUN_KEEP_ALIVE_MS = 60_000;

export interface RenderPageResult {
  html: string;
  attempted: boolean;
  rendered: boolean;
  finalUrl?: string;
  error?: string;
}
interface BrowserRunSession {
  sessionId: string;
  webSocketDebuggerUrl: string;
}

export function isJavascriptShell(html: string): boolean {
  const visibleText = extractVisibleText(html, {
    excludeNavigation: true,
    maxLength: 2_000,
  });
  const words = visibleText.split(/\s+/).filter(Boolean).length;
  return (
    /<script\b/i.test(html) &&
    words < 45 &&
    (/id=["'](?:__next|root|app)["']/i.test(html) || visibleText.length < 180)
  );
}

async function readBoundedResponse(
  response: Response,
  maxBytes: number,
): Promise<string> {
  const declaredLength = Number(response.headers.get('content-length') ?? 0);
  if (declaredLength > maxBytes || !response.body)
    throw new Error(
      'Cloudflare Browser Run returned an invalid or oversized response.',
    );
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => undefined);
        throw new Error(
          'Cloudflare Browser Run response exceeded its size limit.',
        );
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const joined = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    joined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(joined);
}

export async function runBeforeDeadline<T>(
  startOperation: () => Promise<T>,
  deadline: number,
  label: string,
): Promise<T> {
  const remaining = deadline - Date.now();
  if (remaining <= 0)
    throw new Error(label + ' exceeded the JavaScript rendering time budget.');
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      Promise.resolve().then(() => {
        if (Date.now() >= deadline)
          throw new Error(
            label + ' exceeded the JavaScript rendering time budget.',
          );
        return startOperation();
      }),
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () =>
            reject(
              new Error(
                label + ' exceeded the JavaScript rendering time budget.',
              ),
            ),
          remaining,
        );
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function serializePageHtmlWithinLimit(
  page: Pick<Page, 'evaluate'>,
  maxBytes = MAX_RENDER_HTML_BYTES,
): Promise<string> {
  const html = await page.evaluate((limit) => {
    const root = document.documentElement;
    const byteLength = (
      window as Window & { __aiSlopUtf8ByteLength?: (value: string) => number }
    ).__aiSlopUtf8ByteLength;
    if (!root || typeof byteLength !== 'function') return null;

    // Bound the likely serialized size before allocating the full HTML string.
    // Escaped text and attribute values expand by at most six UTF-8 bytes/byte.
    let estimatedBytes = 0;
    let visitedNodes = 0;
    const walker = document.createTreeWalker(root, 0xffffffff);
    for (let node: Node | null = root; node; node = walker.nextNode()) {
      visitedNodes += 1;
      if (visitedNodes > 20_000) return null;
      if (node.nodeType === 1) {
        const element = node as Element;
        estimatedBytes += 128 + byteLength(element.tagName);
        for (const attribute of Array.from(element.attributes)) {
          estimatedBytes +=
            16 + byteLength(attribute.name) + byteLength(attribute.value) * 6;
        }
      } else if (node.nodeValue) {
        estimatedBytes += 16 + byteLength(node.nodeValue) * 6;
      }
      if (estimatedBytes > limit) return null;
    }

    const serialized = root.outerHTML;
    return byteLength(serialized) <= limit ? serialized : null;
  }, maxBytes);
  if (typeof html !== 'string' || Buffer.byteLength(html, 'utf8') > maxBytes)
    throw new Error('Rendered HTML exceeded the configured page limit.');
  return html;
}

export function getBoundedRenderDeadline(
  now: number,
  budgetMs: number,
  crawlDeadline: number,
  existingDeadline: number | null = null,
): number {
  return Math.min(existingDeadline ?? now + budgetMs, crawlDeadline);
}

async function createSession(
  accountId: string,
  apiToken: string,
  host: string,
  timeoutMs: number,
): Promise<BrowserRunSession> {
  const response = await fetch(
    'https://api.cloudflare.com/client/v4/accounts/' +
      accountId +
      '/browser-rendering/devtools/browser?keep_alive=' +
      BROWSER_RUN_KEEP_ALIVE_MS,
    {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + apiToken,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ guardrails: { allowedDomains: [host] } }),
      signal: AbortSignal.timeout(timeoutMs),
      cache: 'no-store',
      redirect: 'error',
    },
  );
  if (!response.ok)
    throw new Error(
      'Cloudflare Browser Run session creation failed with HTTP ' +
        response.status +
        '.',
    );
  const payload = JSON.parse(
    await readBoundedResponse(response, MAX_CONTROL_RESPONSE_BYTES),
  ) as {
    sessionId?: unknown;
    webSocketDebuggerUrl?: unknown;
    result?: { sessionId?: unknown; webSocketDebuggerUrl?: unknown };
  };
  const sessionId = payload.sessionId ?? payload.result?.sessionId;
  const webSocketDebuggerUrl =
    payload.webSocketDebuggerUrl ?? payload.result?.webSocketDebuggerUrl;
  const prefix =
    'wss://api.cloudflare.com/client/v4/accounts/' +
    accountId +
    '/browser-rendering/devtools/browser/';
  if (
    typeof sessionId !== 'string' ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      sessionId,
    ) ||
    typeof webSocketDebuggerUrl !== 'string' ||
    !webSocketDebuggerUrl.startsWith(prefix)
  )
    throw new Error(
      'Cloudflare Browser Run returned an invalid browser session.',
    );
  return { sessionId, webSocketDebuggerUrl };
}

async function closeSession(
  accountId: string,
  apiToken: string,
  sessionId: string,
): Promise<void> {
  await fetch(
    'https://api.cloudflare.com/client/v4/accounts/' +
      accountId +
      '/browser-rendering/devtools/browser/' +
      sessionId,
    {
      method: 'DELETE',
      headers: { Authorization: 'Bearer ' + apiToken },
      signal: AbortSignal.timeout(1_500),
      cache: 'no-store',
      redirect: 'error',
    },
  ).catch(() => undefined);
}

export interface BrowserRendererDependencies {
  createSession?: typeof createSession;
  closeSession?: typeof closeSession;
  connectOverCDP?: typeof chromium.connectOverCDP;
  resolveAddress?: typeof resolvePublicAddress;
}

export function createSafeBrowserRenderer(
  inputUrl: string,
  options: { maxDurationMs?: number; maxPages?: number } = {},
  dependencies: BrowserRendererDependencies = {},
) {
  const createBrowserRunSession = dependencies.createSession ?? createSession;
  const closeBrowserRunSession = dependencies.closeSession ?? closeSession;
  const connectOverCDP =
    dependencies.connectOverCDP ?? chromium.connectOverCDP.bind(chromium);
  const resolveAddress = dependencies.resolveAddress ?? resolvePublicAddress;
  let config: ReturnType<typeof getCloudflareBrowserRunConfig> = null;
  try {
    config = getCloudflareBrowserRunConfig();
  } catch {
    config = null;
  }
  const host = new URL(inputUrl).hostname.toLowerCase().replace(/^\[|\]$/g, '');
  const budget = Math.max(
    1_000,
    Math.min(10_000, options.maxDurationMs ?? DEFAULT_RENDER_BUDGET_MS),
  );
  const maxPages = Math.max(
    1,
    Math.min(MAX_RENDER_PAGES, options.maxPages ?? MAX_RENDER_PAGES),
  );
  let deadline: number | null = null;
  let queue: Promise<void> = Promise.resolve();
  let attempted = 0;
  let browser: Browser | null = null;
  let sessionId: string | null = null;
  let scanAddress: string | null = null;
  let shuttingDown = false;
  let closePromise: Promise<void> | null = null;
  const closedSessions = new Set<string>();

  async function closeSessionOnce(id: string): Promise<void> {
    if (!config || closedSessions.has(id)) return;
    closedSessions.add(id);
    await closeBrowserRunSession(config.accountId, config.apiToken, id);
  }

  async function getBrowser(timeoutMs: number): Promise<Browser> {
    if (!config) throw new Error('Cloudflare Browser Run is not configured.');
    if (shuttingDown) throw new Error('Browser renderer is shutting down.');
    if (browser?.isConnected()) return browser;
    if (sessionId) await closeSessionOnce(sessionId);
    browser = null;
    sessionId = null;
    const session = await createBrowserRunSession(
      config.accountId,
      config.apiToken,
      host,
      timeoutMs,
    );
    if (shuttingDown) {
      await closeSessionOnce(session.sessionId);
      throw new Error('Browser renderer is shutting down.');
    }
    sessionId = session.sessionId;
    try {
      const connectedBrowser = await connectOverCDP(
        session.webSocketDebuggerUrl,
        {
          headers: { Authorization: 'Bearer ' + config.apiToken },
          timeout: Math.max(500, Math.min(2_500, timeoutMs)),
        },
      );
      if (shuttingDown) {
        await connectedBrowser.close().catch(() => undefined);
        await closeSessionOnce(session.sessionId);
        if (sessionId === session.sessionId) sessionId = null;
        throw new Error('Browser renderer is shutting down.');
      }
      browser = connectedBrowser;
      return connectedBrowser;
    } catch (error) {
      await closeSessionOnce(session.sessionId);
      if (sessionId === session.sessionId) sessionId = null;
      throw error;
    }
  }

  async function renderPage(
    url: string,
    html: string,
    robotsTxt: string,
    crawlDeadline: number,
  ): Promise<RenderPageResult> {
    if (shuttingDown)
      return {
        html,
        attempted: false,
        rendered: false,
        error: 'Browser renderer is shutting down.',
      };
    if (!isJavascriptShell(html))
      return { html, attempted: false, rendered: false };
    if (!config)
      return {
        html,
        attempted: false,
        rendered: false,
        error:
          'Cloudflare Browser Run is not configured; static HTML retained.',
      };
    deadline = getBoundedRenderDeadline(
      Date.now(),
      budget,
      crawlDeadline,
      deadline,
    );
    if (attempted >= maxPages || Date.now() >= deadline)
      return {
        html,
        attempted: false,
        rendered: false,
        error: 'JavaScript rendering budget reached; static HTML retained.',
      };
    attempted++;
    let context: BrowserContext | null = null;
    let page: Page | null = null;
    try {
      const target = new URL(url);
      if (
        target.hostname.toLowerCase().replace(/^\[|\]$/g, '') !== host ||
        !['http:', 'https:'].includes(target.protocol) ||
        target.username ||
        target.password ||
        (target.port &&
          target.port !== (target.protocol === 'https:' ? '443' : '80')) ||
        !allowedByRobots(robotsTxt, target.pathname + target.search)
      )
        throw new Error('Page is outside the permitted same-host crawl scope.');
      if (Buffer.byteLength(robotsTxt, 'utf8') > 256_000)
        throw new Error('robots.txt exceeds the Browser Run limit.');
      let remaining = deadline - Date.now();
      if (remaining < 500)
        throw new Error('JavaScript rendering time budget exhausted.');

      // Cloudflare enforces the hostname allowlist. DNS checks detect changes
      // around the session, but Browser Run does not expose socket-level pinning.
      const resolved = await runBeforeDeadline(
        () => resolveAddress(host, Math.min(1_500, remaining)),
        deadline,
        'DNS validation',
      );
      if (scanAddress && scanAddress !== resolved.address)
        throw new Error(
          'Target DNS changed during the scan; rendering was rejected.',
        );
      scanAddress = resolved.address;
      remaining = deadline - Date.now();
      if (remaining < 500)
        throw new Error('JavaScript rendering time budget exhausted.');

      const activeBrowser = await runBeforeDeadline(
        () => getBrowser(Math.min(2_000, remaining)),
        deadline,
        'Browser session setup',
      );
      context = await runBeforeDeadline(
        () =>
          activeBrowser.newContext({
            javaScriptEnabled: true,
            serviceWorkers: 'block',
            acceptDownloads: false,
            ignoreHTTPSErrors: false,
            viewport: { width: 1365, height: 900 },
            deviceScaleFactor: 1,
            reducedMotion: 'reduce',
          }),
        deadline,
        'Browser context creation',
      );
      await runBeforeDeadline(
        () =>
          context!.addInitScript(() => {
            const Encoder = window.TextEncoder;
            const encoder = new Encoder();
            const byteLength = (value: string) =>
              encoder.encode(value).byteLength;
            Object.freeze(Encoder.prototype);
            Object.freeze(Encoder);
            Object.defineProperty(window, '__aiSlopUtf8ByteLength', {
              value: Object.freeze(byteLength),
              configurable: false,
              writable: false,
            });
            for (const api of [
              'RTCPeerConnection',
              'webkitRTCPeerConnection',
              'WebTransport',
            ]) {
              Object.defineProperty(window, api, {
                value: undefined,
                configurable: false,
                writable: false,
              });
            }
          }),
        deadline,
        'Browser initialization',
      );
      await runBeforeDeadline(
        () =>
          context!.route('**/*', async (route) => {
            if (
              !isAllowedBrowserRequest(
                route.request().url(),
                route.request().method(),
                host,
                robotsTxt,
              )
            ) {
              await route.abort('blockedbyclient');
              return;
            }
            await route.continue();
          }),
        deadline,
        'Request guard setup',
      );
      context.routeWebSocket('**/*', (socket) => socket.close());
      page = await runBeforeDeadline(
        () => context!.newPage(),
        deadline,
        'Page creation',
      );
      page.setDefaultNavigationTimeout(Math.min(MAX_PAGE_RENDER_MS, remaining));
      page.setDefaultTimeout(Math.min(MAX_PAGE_RENDER_MS, remaining));
      page.on('dialog', (dialog) => {
        void dialog.dismiss().catch(() => undefined);
      });
      page.on('popup', (popup) => {
        void popup.close().catch(() => undefined);
      });

      const response = await runBeforeDeadline(
        () =>
          page!.goto(target.toString(), {
            waitUntil: 'domcontentloaded',
            timeout: Math.min(MAX_PAGE_RENDER_MS, remaining),
          }),
        deadline,
        'Page navigation',
      );
      if (!response || response.status() < 200 || response.status() >= 400)
        throw new Error(
          'Browser Run navigation did not return a successful page.',
        );
      await runBeforeDeadline(
        () =>
          page!.waitForLoadState('networkidle', {
            timeout: Math.min(450, Math.max(1, deadline! - Date.now())),
          }),
        deadline,
        'Page stabilization',
      ).catch(() => undefined);

      const finalUrl = new URL(page.url());
      if (
        finalUrl.hostname.toLowerCase().replace(/^\[|\]$/g, '') !== host ||
        !['http:', 'https:'].includes(finalUrl.protocol) ||
        finalUrl.username ||
        finalUrl.password ||
        (finalUrl.port &&
          finalUrl.port !== (finalUrl.protocol === 'https:' ? '443' : '80')) ||
        !allowedByRobots(robotsTxt, finalUrl.pathname + finalUrl.search)
      )
        throw new Error(
          'Rendered navigation left the permitted same-host crawl scope.',
        );
      if (deadline - Date.now() < 250)
        throw new Error('JavaScript rendering time budget exhausted.');
      const after = await runBeforeDeadline(
        () => resolveAddress(host, Math.min(1_000, deadline! - Date.now())),
        deadline,
        'Final DNS validation',
      );
      if (after.address !== scanAddress)
        throw new Error(
          'Target DNS changed during rendering; rendered HTML was discarded.',
        );

      const renderedHtml = await runBeforeDeadline(
        () => serializePageHtmlWithinLimit(page!),
        deadline,
        'Rendered HTML serialization',
      );
      if (Buffer.byteLength(renderedHtml, 'utf8') > MAX_RENDER_HTML_BYTES)
        throw new Error('Rendered HTML exceeded the configured page limit.');
      const words = extractVisibleText(renderedHtml, {
        excludeNavigation: true,
        maxLength: 2_000,
      })
        .split(/\s+/)
        .filter(Boolean).length;
      if (words <= 3)
        return {
          html,
          attempted: true,
          rendered: false,
          error:
            'JavaScript finished without exposing meaningful visible text.',
        };
      return {
        html: renderedHtml,
        attempted: true,
        rendered: true,
        finalUrl: finalUrl.toString(),
      };
    } catch (error) {
      return {
        html,
        attempted: true,
        rendered: false,
        error:
          error instanceof Error
            ? error.message.slice(0, 160)
            : 'Cloudflare Browser Run failed.',
      };
    } finally {
      if (context)
        await Promise.race([
          context.close().catch(() => undefined),
          new Promise<void>((resolve) => setTimeout(resolve, 500)),
        ]);
    }
  }

  return {
    enabled: Boolean(config),
    renderPage(
      url: string,
      html: string,
      robotsTxt: string,
      crawlDeadline = Number.POSITIVE_INFINITY,
    ): Promise<RenderPageResult> {
      const task = queue.then(() =>
        renderPage(url, html, robotsTxt, crawlDeadline),
      );
      queue = task.then(
        () => undefined,
        () => undefined,
      );
      return task;
    },
    close(): Promise<void> {
      if (closePromise) return closePromise;
      shuttingDown = true;
      closePromise = (async () => {
        await queue;
        const activeBrowser = browser;
        browser = null;
        if (activeBrowser) {
          await Promise.race([
            activeBrowser.close().catch(() => undefined),
            new Promise<void>((resolve) => setTimeout(resolve, 750)),
          ]);
        }
        const activeSessionId = sessionId;
        sessionId = null;
        if (activeSessionId) await closeSessionOnce(activeSessionId);
      })();
      return closePromise;
    },
  };
}
