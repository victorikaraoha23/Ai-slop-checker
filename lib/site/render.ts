import { randomUUID } from 'node:crypto';
import { extractVisibleText } from '@/lib/html';
import { readBoundedJsonResponse } from '@/lib/api';
import { getBrowserRendererConfig } from '@/lib/env';
import { resolvePublicAddress } from '@/lib/safe-fetch';
import { allowedByRobots, isAllowedBrowserRequest } from './robots';

const MAX_RENDER_PAGES = 3;
const MAX_RENDER_HTML_BYTES = 600_000;
const DEFAULT_RENDER_BUDGET_MS = 7_000;
const MAX_PAGE_RENDER_MS = 3_200;

export interface RenderPageResult {
  html: string;
  attempted: boolean;
  rendered: boolean;
  finalUrl?: string;
  error?: string;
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

export function getBoundedRenderDeadline(
  now: number,
  budgetMs: number,
  crawlDeadline: number,
  existingDeadline: number | null = null,
): number {
  return Math.min(existingDeadline ?? now + budgetMs, crawlDeadline);
}

export interface IsolatedRendererDependencies {
  resolveAddress?: typeof resolvePublicAddress;
  fetcher?: typeof fetch;
  createSessionId?: () => string;
}

export function createSafeBrowserRenderer(
  inputUrl: string,
  options: { maxDurationMs?: number; maxPages?: number } = {},
  dependencies: IsolatedRendererDependencies = {},
) {
  const config = (() => {
    try { return getBrowserRendererConfig(); } catch { return null; }
  })();
  const resolveAddress = dependencies.resolveAddress ?? resolvePublicAddress;
  const fetcher = dependencies.fetcher ?? fetch;
  const createSessionId = dependencies.createSessionId ?? randomUUID;
  const host = new URL(inputUrl).hostname.toLowerCase().replace(/^\[|\]$/g, '');
  const budget = Math.max(1_000, Math.min(10_000, options.maxDurationMs ?? DEFAULT_RENDER_BUDGET_MS));
  const maxPages = Math.max(1, Math.min(MAX_RENDER_PAGES, options.maxPages ?? MAX_RENDER_PAGES));
  const sessionId = createSessionId();
  let deadline: number | null = null;
  let queue: Promise<void> = Promise.resolve();
  let attempted = 0;
  let pinnedAddress: string | null = null;
  let shuttingDown = false;
  let closePromise: Promise<void> | null = null;

  async function request(path: '/render' | '/close', body: Record<string, unknown>, timeoutMs: number): Promise<unknown> {
    if (!config) throw new Error('The isolated browser renderer is not configured.');
    const response = await fetcher(config.baseUrl + path, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + config.token,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(body),
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(Math.max(250, timeoutMs)),
    });
    const payload = await readBoundedJsonResponse(response, 4_000_000) as {
      ok?: unknown;
      error?: unknown;
      html?: unknown;
      finalUrl?: unknown;
    };
    if (!response.ok || payload?.ok !== true) {
      const message = typeof payload?.error === 'string' ? payload.error.slice(0, 160) : 'The isolated browser renderer returned an error.';
      throw new Error(message);
    }
    return payload;
  }

  async function renderPage(
    url: string,
    html: string,
    robotsTxt: string,
    crawlDeadline: number,
  ): Promise<RenderPageResult> {
    if (shuttingDown) return { html, attempted: false, rendered: false, error: 'Browser renderer is shutting down.' };
    if (!isJavascriptShell(html)) return { html, attempted: false, rendered: false };
    if (!config) return { html, attempted: false, rendered: false, error: 'The isolated browser renderer is not configured; static HTML retained.' };
    deadline = getBoundedRenderDeadline(Date.now(), budget, crawlDeadline, deadline);
    if (attempted >= maxPages || Date.now() >= deadline) {
      return { html, attempted: false, rendered: false, error: 'JavaScript rendering budget reached; static HTML retained.' };
    }
    attempted++;
    try {
      const target = new URL(url);
      if (
        target.hostname.toLowerCase().replace(/^\[|\]$/g, '') !== host ||
        !['http:', 'https:'].includes(target.protocol) ||
        target.username || target.password ||
        (target.port && target.port !== (target.protocol === 'https:' ? '443' : '80')) ||
        !allowedByRobots(robotsTxt, target.pathname + target.search)
      ) throw new Error('Page is outside the permitted same-host crawl scope.');
      if (Buffer.byteLength(robotsTxt, 'utf8') > 256_000) throw new Error('robots.txt exceeds the renderer limit.');

      let remaining = deadline - Date.now();
      if (remaining < 500) throw new Error('JavaScript rendering time budget exhausted.');
      const resolved = await resolveAddress(host, Math.min(1_500, remaining));
      if (pinnedAddress && pinnedAddress !== resolved.address) {
        throw new Error('Target DNS changed during the scan; rendering was rejected.');
      }
      pinnedAddress = resolved.address;
      remaining = deadline - Date.now();
      if (remaining < 500) throw new Error('JavaScript rendering time budget exhausted.');

      const payload = await request('/render', {
        sessionId,
        url: target.toString(),
        host,
        pinnedAddress,
        robotsTxt,
        timeoutMs: Math.min(MAX_PAGE_RENDER_MS, remaining),
      }, Math.min(4_500, remaining)) as { html?: unknown; finalUrl?: unknown };

      if (typeof payload.html !== 'string' || Buffer.byteLength(payload.html, 'utf8') > MAX_RENDER_HTML_BYTES) {
        throw new Error('Isolated browser renderer returned invalid or oversized HTML.');
      }
      const finalUrl = typeof payload.finalUrl === 'string' ? new URL(payload.finalUrl) : target;
      if (
        finalUrl.hostname.toLowerCase().replace(/^\[|\]$/g, '') !== host ||
        !['http:', 'https:'].includes(finalUrl.protocol) ||
        finalUrl.username || finalUrl.password ||
        (finalUrl.port && finalUrl.port !== (finalUrl.protocol === 'https:' ? '443' : '80')) ||
        !allowedByRobots(robotsTxt, finalUrl.pathname + finalUrl.search) ||
        !isAllowedBrowserRequest(finalUrl.toString(), 'GET', host, robotsTxt)
      ) throw new Error('Rendered navigation left the permitted same-host crawl scope.');

      const words = extractVisibleText(payload.html, { excludeNavigation: true, maxLength: 2_000 }).split(/\s+/).filter(Boolean).length;
      if (words <= 3) return { html, attempted: true, rendered: false, error: 'JavaScript finished without exposing meaningful visible text.' };
      return { html: payload.html, attempted: true, rendered: true, finalUrl: finalUrl.toString() };
    } catch (error) {
      return {
        html,
        attempted: true,
        rendered: false,
        error: error instanceof Error ? error.message.slice(0, 160) : 'Isolated browser rendering failed.',
      };
    }
  }

  return {
    enabled: Boolean(config),
    renderPage(url: string, html: string, robotsTxt: string, crawlDeadline = Number.POSITIVE_INFINITY): Promise<RenderPageResult> {
      const task = queue.then(() => renderPage(url, html, robotsTxt, crawlDeadline));
      queue = task.then(() => undefined, () => undefined);
      return task;
    },
    close(): Promise<void> {
      if (closePromise) return closePromise;
      shuttingDown = true;
      closePromise = (async () => {
        await queue;
        if (!config || !pinnedAddress) return;
        await request('/close', { sessionId }, 1_500).catch(() => undefined);
      })();
      return closePromise;
    },
  };
}
