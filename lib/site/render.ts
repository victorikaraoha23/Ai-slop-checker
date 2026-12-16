import {
  chromium,
  type Browser,
  type BrowserContext,
  type Page,
} from 'playwright-core';
import { getBrowserlessConfig } from '@/lib/env';
import { extractVisibleText } from '@/lib/html';
import { resolvePublicAddress } from '@/lib/safe-fetch';
import { allowedByRobots, isAllowedBrowserRequest, normalizeHostname } from './robots';
import { isJavascriptShell, MAX_RENDER_HTML_BYTES, runBeforeDeadline, serializePageHtmlWithinLimit, getBoundedRenderDeadline } from './render-utils';

const MAX_RENDER_PAGES = 3;
const DEFAULT_RENDER_BUDGET_MS = 11_000;
const MAX_PAGE_RENDER_MS = 3_200;

export interface RenderPageResult {
  html: string;
  attempted: boolean;
  rendered: boolean;
  finalUrl?: string;
  error?: string;
}
export interface BrowserRendererDependencies {
  connectOverCDP?: typeof chromium.connectOverCDP;
  resolveAddress?: typeof resolvePublicAddress;
}

export function createSafeBrowserRenderer(
  inputUrl: string,
  options: { maxDurationMs?: number; maxPages?: number } = {},
  dependencies: BrowserRendererDependencies = {},
) {
  const connectOverCDP =
    dependencies.connectOverCDP ?? chromium.connectOverCDP.bind(chromium);
  const resolveAddress = dependencies.resolveAddress ?? resolvePublicAddress;
  let config: ReturnType<typeof getBrowserlessConfig> = null;
  try {
    config = getBrowserlessConfig();
  } catch {
    config = null;
  }
  const host = normalizeHostname(new URL(inputUrl).hostname);
  const budget = Math.max(
    1_000,
    Math.min(12_000, options.maxDurationMs ?? DEFAULT_RENDER_BUDGET_MS),
  );
  const maxPages = Math.max(
    1,
    Math.min(MAX_RENDER_PAGES, options.maxPages ?? MAX_RENDER_PAGES),
  );
  let deadline: number | null = null;
  let queue: Promise<void> = Promise.resolve();
  let attempted = 0;
  let browser: Browser | null = null;
  let scanAddress: string | null = null;
  let shuttingDown = false;
  let closePromise: Promise<void> | null = null;
  async function getBrowser(timeoutMs: number): Promise<Browser> {
    if (!config) throw new Error('Browserless is not configured.');
    if (shuttingDown) throw new Error('Browser renderer is shutting down.');
    if (browser?.isConnected()) return browser;
    browser = null;
    const endpoint = new URL('wss://' + config.endpoint);
    endpoint.searchParams.set('token', config.token);
    // Bound the remote session lifetime. The application-level render deadline
    // remains much shorter and is enforced independently. Allow up to five seconds
    // for a cold or queued managed-browser session to establish its CDP socket.
    endpoint.searchParams.set('timeout', '120000');
    const connectedBrowser = await connectOverCDP(endpoint.toString(), {
      timeout: Math.max(500, Math.min(5_000, timeoutMs)),
    });
    if (shuttingDown) {
      await connectedBrowser.close().catch(() => undefined);
      throw new Error('Browser renderer is shutting down.');
    }
    browser = connectedBrowser;
    return connectedBrowser;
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
          'Browserless is not configured; static HTML retained.',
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
        normalizeHostname(target.hostname) !== host ||
        !['http:', 'https:'].includes(target.protocol) ||
        target.username ||
        target.password ||
        (target.port &&
          target.port !== (target.protocol === 'https:' ? '443' : '80')) ||
        !allowedByRobots(robotsTxt, target.pathname + target.search)
      )
        throw new Error('Page is outside the permitted same-host crawl scope.');
      if (Buffer.byteLength(robotsTxt, 'utf8') > 256_000)
        throw new Error('robots.txt exceeds the Browserless limit.');
      let remaining = deadline - Date.now();
      if (remaining < 500)
        throw new Error('JavaScript rendering time budget exhausted.');

      // Browserless is a remote managed browser. We enforce same-host request
      // filtering here and compare DNS before/after navigation, but cannot pin
      // the remote browser socket to this resolved address.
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
        () => getBrowser(Math.min(4_500, remaining)),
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
          'Browserless navigation did not return a successful page.',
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
        normalizeHostname(finalUrl.hostname) !== host ||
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
            ? error.message
                .replace(config?.token ?? '', '[redacted]')
                .slice(0, 160)
            : 'Browserless failed.',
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
      })();
      return closePromise;
    },
  };
}
