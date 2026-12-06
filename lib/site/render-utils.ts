import type { Page } from 'playwright-core';
import { extractVisibleText } from '@/lib/html';

export const MAX_RENDER_HTML_BYTES = 600_000;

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

