import { randomUUID } from 'node:crypto';
import { extractVisibleText } from '@/lib/html';
import { getBrowserRendererConfig } from '@/lib/env';
import { resolvePublicAddress } from '@/lib/safe-fetch';
import { allowedByRobots } from './robots';

const MAX_RENDER_PAGES = 3;
const MAX_RENDER_HTML_BYTES = 600_000;
const MAX_RENDER_RESPONSE_BYTES = 1_500_000;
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
  const visibleText = extractVisibleText(html, { excludeNavigation: true, maxLength: 2_000 });
  const words = visibleText.split(/\s+/).filter(Boolean).length;
  const hasScript = /<script\b/i.test(html);
  const hasAppRoot = /id=["'](?:__next|root|app)["']/i.test(html);
  return hasScript && words < 45 && (hasAppRoot || visibleText.length < 180);
}

async function readBoundedResponse(response: Response): Promise<string> {
  const declaredLength = Number(response.headers.get('content-length') ?? 0);
  if (declaredLength > MAX_RENDER_RESPONSE_BYTES) {
    throw new Error('The isolated renderer returned an oversized response.');
  }
  if (!response.body) throw new Error('The isolated renderer returned an empty response.');
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_RENDER_RESPONSE_BYTES) {
        await reader.cancel().catch(() => undefined);
        throw new Error('The isolated renderer response exceeded its size limit.');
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

export function getBoundedRenderDeadline(now: number, budgetMs: number, crawlDeadline: number, existingDeadline: number | null = null): number {
  return Math.min(existingDeadline ?? now + budgetMs, crawlDeadline);
}

export function createSafeBrowserRenderer(
  inputUrl: string,
  options: { maxDurationMs?: number; maxPages?: number } = {},
) {
  let config: ReturnType<typeof getBrowserRendererConfig> = null;
  try {
    config = getBrowserRendererConfig();
  } catch {
    config = null;
  }
  const origin = new URL(inputUrl);
  const host = origin.hostname.toLowerCase();
  const renderBudgetMs = Math.max(1_000, Math.min(10_000, options.maxDurationMs ?? DEFAULT_RENDER_BUDGET_MS));
  let deadline: number | null = null;
  let renderQueue: Promise<void> = Promise.resolve();
  const maxPages = Math.max(1, Math.min(MAX_RENDER_PAGES, options.maxPages ?? MAX_RENDER_PAGES));
  let attempted = 0;
  const sessionId = randomUUID();

  async function performRenderPage(url: string, html: string, robotsTxt: string, crawlDeadline: number): Promise<RenderPageResult> {
    if (!isJavascriptShell(html)) return { html, attempted: false, rendered: false };
    if (!config) {
      return { html, attempted: false, rendered: false, error: 'Isolated browser renderer is not configured; static HTML retained.' };
    }
    deadline = getBoundedRenderDeadline(Date.now(), renderBudgetMs, crawlDeadline, deadline);
    if (attempted >= maxPages || Date.now() >= deadline) {
      return { html, attempted: false, rendered: false, error: 'JavaScript rendering budget reached; static HTML retained.' };
    }
    attempted++;
    try {
      const target = new URL(url);
      if (target.hostname.toLowerCase() !== host || !allowedByRobots(robotsTxt, target.pathname + target.search)) {
        throw new Error('Page is outside the permitted same-host crawl scope.');
      }
      const remaining = deadline - Date.now();
      if (remaining < 250) throw new Error('JavaScript rendering time budget exhausted.');
      if (Buffer.byteLength(robotsTxt, 'utf8') > 256_000) {
        throw new Error('robots.txt exceeds the isolated renderer limit; static HTML retained.');
      }
      const pinned = await resolvePublicAddress(host, Math.min(2_000, Math.max(1, remaining)));
      const requestRemaining = deadline - Date.now();
      if (requestRemaining < 500) throw new Error('JavaScript rendering time budget exhausted.');
      const response = await fetch(config.url + '/render', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + config.token, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId, url: target.toString(), host, pinnedAddress: pinned.address, robotsTxt,
          timeoutMs: Math.min(MAX_PAGE_RENDER_MS, requestRemaining),
        }),
        signal: AbortSignal.timeout(Math.min(MAX_PAGE_RENDER_MS + 2_800, requestRemaining)),
        cache: 'no-store',
        redirect: 'error',
      });
      if (!response.ok) throw new Error('Isolated browser renderer returned HTTP ' + response.status + '.');
      const payload = JSON.parse(await readBoundedResponse(response)) as { html?: unknown; finalUrl?: unknown };
      if (typeof payload.html !== 'string' || typeof payload.finalUrl !== 'string') {
        throw new Error('Isolated browser renderer returned an invalid result.');
      }
      if (Buffer.byteLength(payload.html, 'utf8') > MAX_RENDER_HTML_BYTES) {
        throw new Error('Rendered HTML exceeded the 600 KB page limit.');
      }
      const finalUrl = new URL(payload.finalUrl);
      if (
        finalUrl.hostname.toLowerCase() !== host || !['http:', 'https:'].includes(finalUrl.protocol) ||
        finalUrl.username || finalUrl.password ||
        (finalUrl.port && finalUrl.port !== (finalUrl.protocol === 'https:' ? '443' : '80')) ||
        !allowedByRobots(robotsTxt, finalUrl.pathname + finalUrl.search)
      ) throw new Error('Rendered navigation left the permitted same-host crawl scope.');
      const renderedWords = extractVisibleText(payload.html, { excludeNavigation: true, maxLength: 2_000 })
        .split(/\s+/).filter(Boolean).length;
      if (renderedWords <= 3) {
        return { html, attempted: true, rendered: false, error: 'JavaScript finished without exposing meaningful visible text.' };
      }
      return { html: payload.html, attempted: true, rendered: true, finalUrl: finalUrl.toString() };
    } catch (error) {
      return { html, attempted: true, rendered: false,
        error: error instanceof Error ? error.message.slice(0, 160) : 'Isolated browser rendering failed.' };
    }
  }

  return {
    enabled: Boolean(config),
    renderPage(url: string, html: string, robotsTxt: string, crawlDeadline = Number.POSITIVE_INFINITY): Promise<RenderPageResult> {
      const task = renderQueue.then(() => performRenderPage(url, html, robotsTxt, crawlDeadline));
      renderQueue = task.then(() => undefined, () => undefined);
      return task;
    },
    async close(): Promise<void> {
      await renderQueue;
      if (!config || attempted === 0) return;
      await fetch(config.url + '/close', {
        method: 'POST',
        headers: {
          Authorization: 'Bearer ' + config.token,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ sessionId }),
        signal: AbortSignal.timeout(1_500),
        cache: 'no-store',
        redirect: 'error',
      }).catch(() => undefined);
    },
  };
}
