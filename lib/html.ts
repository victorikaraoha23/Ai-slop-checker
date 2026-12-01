import { parse } from 'parse5';

export interface HtmlAttribute {
  name: string;
  value: string;
}

export interface HtmlNode {
  nodeName: string;
  tagName?: string;
  value?: string;
  attrs?: HtmlAttribute[];
  childNodes?: HtmlNode[];
}

export function parseHtmlDocument(source: string): HtmlNode {
  return parse(source) as unknown as HtmlNode;
}

export function getAttribute(node: HtmlNode, name: string): string | undefined {
  return node.attrs?.find((attribute) => attribute.name === name.toLowerCase())?.value;
}

export function isVisibleElement(node: HtmlNode): boolean {
  if (!node.tagName) return true;
  if (['script', 'style', 'noscript', 'template', 'head'].includes(node.tagName)) return false;
  if (getAttribute(node, 'hidden') !== undefined) return false;
  if (getAttribute(node, 'aria-hidden')?.toLowerCase() === 'true') return false;
  const style = getAttribute(node, 'style')?.replace(/\\s+/g, '').toLowerCase() ?? '';
  if (/display:none|visibility:hidden|content-visibility:hidden/.test(style)) return false;
  return true;
}

export function walkHtml(node: HtmlNode, visit: (node: HtmlNode) => void): void {
  visit(node);
  for (const child of node.childNodes ?? []) walkHtml(child, visit);
}

export function textContent(node: HtmlNode): string {
  if (node.nodeName === '#text') return node.value ?? '';
  if (node.tagName && !isVisibleElement(node)) return '';
  return (node.childNodes ?? []).map(textContent).join(' ');
}

export function extractVisibleText(source: string, options: { excludeNavigation?: boolean; maxLength?: number } = {}): string {
  const document = parseHtmlDocument(source);
  const chunks: string[] = [];
  const excluded = new Set(['script', 'style', 'noscript', 'template', 'svg']);
  if (options.excludeNavigation) {
    excluded.add('nav');
    excluded.add('footer');
    excluded.add('aside');
  }

  const collect = (node: HtmlNode, hidden = false): void => {
    const tag = node.tagName ?? '';
    const nowHidden = hidden || (Boolean(tag) && (!isVisibleElement(node) || excluded.has(tag)));
    if (node.nodeName === '#text' && !hidden) {
      const value = (node.value ?? '').replace(/\\s+/g, ' ').trim();
      if (value) chunks.push(value);
      return;
    }
    if (nowHidden) return;
    for (const child of node.childNodes ?? []) collect(child, nowHidden);
  };

  collect(document);
  return chunks.join(' ').replace(/\\s+/g, ' ').trim().slice(0, options.maxLength ?? 60_000);
}
