import type { Finding, GoodMark, Verdict } from './types';
import { parseHtmlDocument, getAttribute, isVisibleElement, textContent, walkHtml, type HtmlNode } from './html';

const CLICHE_PHRASES: Array<[RegExp, string]> = [
  [/\bdelve\b/i, 'delve'],
  [/\bunlock\b/i, 'unlock'],
  [/\bunleash\b/i, 'unleash'],
  [/\belevate\b/i, 'elevate'],
  [/\bsupercharge\b/i, 'supercharge'],
  [/\bseamless(ly)?\b/i, 'seamless'],
  [/\bgame[- ]?changer/i, 'game-changer'],
  [/\brevolutioniz/i, 'revolutionize'],
  [/\bcutting[- ]?edge/i, 'cutting-edge'],
  [/\bnext[- ]?level/i, 'next-level'],
  [/\bempower\b/i, 'empower'],
  [/\bstreamline\b/i, 'streamline'],
  [/\brobust\b/i, 'robust'],
  [/\bleverage\b/i, 'leverage'],
  [/\ball[- ]?in[- ]?one/i, 'all-in-one'],
  [/\btransform your\b/i, 'transform your'],
  [/\btake your .* to the next level/i, 'next level'],
  [/\blike never before/i, 'like never before'],
  [/\bat your fingertips/i, 'at your fingertips'],
  [/\bpowerful yet (simple|easy)/i, 'powerful-yet-simple'],
];

function countMatches(hay: string, re: RegExp): number {
  const m = hay.match(re);
  return m ? m.length : 0;
}

function snippetAround(hay: string, idx: number, radius = 42): string {
  const start = Math.max(0, idx - radius);
  const end = Math.min(hay.length, idx + radius);
  return hay.slice(start, end).replace(/\s+/g, ' ').trim();
}

export function analyzeHtml(rawHtml: string, pageText?: string): { findings: Finding[]; goodMarks: GoodMark[] } {
  const html = rawHtml.slice(0, 600_000);
  const document = parseHtmlDocument(html);
  const body = findFirst(document, 'body') ?? document;
  const text = (pageText ?? textContent(body)).slice(0, 60_000);
  const textLower = text.toLowerCase();
  const findings: Finding[] = [];
  const goodMarks: GoodMark[] = [];

  // HTML structure is parsed according to the HTML parsing algorithm. We only
  // score concrete content defects; SEO hygiene checks are informational.
  detectCopy(findings, goodMarks, textLower, text);
  detectSeoHygiene(document, findings, goodMarks);

  return { findings, goodMarks };
}

function findFirst(root: HtmlNode, tagName: string): HtmlNode | undefined {
  let found: HtmlNode | undefined;
  walkHtml(root, (node) => {
    if (!found && node.tagName === tagName) found = node;
  });
  return found;
}

function push(findings: Finding[], f: Finding) {
  // Zero-point findings are informational quality checks, not AI-slop evidence.
  if (f.points >= 0) findings.push(f);
}

function detectCopy(findings: Finding[], good: GoodMark[], textLower: string, text: string) {
  const hits: string[] = [];
  const examples: string[] = [];
  for (const [re, name] of CLICHE_PHRASES) {
    const m = text.match(re);
    if (m && m.index !== undefined) {
      hits.push(name);
      if (examples.length < 3) examples.push(snippetAround(text, m.index));
    }
  }

  // Cliches are weak editorial signals. They are never proof of AI authorship,
  // and a single phrase is not worth reporting.
  if (hits.length >= 4) {
    push(findings, {
      id: 'copy-cliche',
      category: 'copy',
      title: 'Generic marketing phrasing',
      points: 0,
      roast: 'A lot of familiar marketing language. Give the copy more concrete detail.',
      note: `Found ${hits.length} distinct stock phrases. This is an editorial suggestion only; phrase frequency is not a reliable AI-authorship signal and does not affect the score.`,
      evidence: examples.map((e) => ({ label: `“${e.slice(0, 90)}…”` })),
    });
  }

  const placeholderPattern = /\blorem ipsum\b|\bTODO(?::|\b)|\bcoming soon\b|\breplace (?:this|me|here)\b|\binsert .{1,40} here\b/i;
  const placeholderMatch = placeholderPattern.exec(text.slice(0, 8000));
  if (placeholderMatch) {
    push(findings, {
      id: 'copy-placeholder',
      category: 'copy',
      title: 'Unfinished placeholder content',
      points: 8,
      roast: 'This looks like draft content that was never replaced.',
      note: 'A recognizable placeholder or TODO appears in the visible page text.',
      evidence: [{ label: snippetAround(text, placeholderMatch.index, 55) }],
    });
  }

  const words = textLower.split(/\s+/).filter(Boolean).length;
  if (words > 40 && hits.length < 4 && !placeholderMatch) {
    good.push({ title: 'No obvious placeholder copy', note: 'No common unfinished-content markers were found in the sampled text.' });
  }
}

function detectSeoHygiene(document: HtmlNode, findings: Finding[], good: GoodMark[]) {
  const head = findFirst(document, 'head');
  const body = findFirst(document, 'body') ?? document;
  let hasUsefulDescription = false;
  let titleNode: HtmlNode | undefined;

  if (head) {
    walkHtml(head, (node) => {
      if (node.tagName === 'meta' &&
          getAttribute(node, 'name')?.toLowerCase() === 'description' &&
          Boolean(getAttribute(node, 'content')?.trim())) {
        hasUsefulDescription = true;
      }
      if (!titleNode && node.tagName === 'title') titleNode = node;
    });
  }

  if (!hasUsefulDescription) {
    push(findings, {
      id: 'seo-desc',
      category: 'layout',
      title: 'SEO: Add a page description',
      points: 0,
      roast: 'Search snippets could use a deliberate summary.',
      note: 'No non-empty meta description was found in the parsed document head. Search engines may generate their own snippet; this is an optimization opportunity, not a ranking penalty.',
      evidence: [{ label: 'No non-empty meta[name="description"] in parsed document head' }],
    });
  }

  let h1Count = 0;
  walkHtml(body, (node) => {
    if (node.tagName === 'h1' && isVisibleElement(node)) h1Count += 1;
  });
  if (h1Count === 0) {
    push(findings, {
      id: 'seo-h1',
      category: 'layout',
      title: 'SEO: No primary H1 detected',
      points: 0,
      roast: 'Give the main page topic a clear, visible heading.',
      note: 'No visible H1 was found in the parsed HTML response. Client-rendered content may not be present in this response, so verify the rendered page before treating this as a confirmed issue.',
      evidence: [{ label: 'No visible H1 element in parsed document body' }],
    });
  } else {
    good.push({ title: 'Primary heading detected', note: `Found ${h1Count} visible H1 element(s) in the parsed document. Multiple H1s are not automatically an error; check that the heading hierarchy is meaningful.` });
  }

  const titleText = titleNode ? textContent(titleNode).replace(/\\s+/g, ' ').trim() : '';
  if (titleText.length >= 5 && !/^(untitled|my (?:v0|next|react|vite) app|new (?:project|app))$/i.test(titleText)) {
    good.push({ title: 'Page title present', note: 'A non-empty document title was found in the parsed document head.' });
  }
}

export function scoreFindings(findings: Finding[]): number {
  const raw = findings.reduce((sum, f) => sum + f.points, 0);
  return Math.max(0, Math.min(100, Math.round(raw)));
}

export function verdictFor(score: number): Verdict {
  if (score >= 75) return { score, label: 'Many observable content issues', summary: 'Several concrete content-quality problems were detected. This is not proof of AI authorship.' };
  if (score >= 55) return { score, label: 'Elevated content-quality concerns', summary: 'Multiple observable issues deserve review; the score does not identify who or what wrote the content.' };
  if (score >= 35) return { score, label: 'Some content-quality concerns', summary: 'A few observable patterns may benefit from editorial review.' };
  if (score >= 15) return { score, label: 'Limited content-quality concerns', summary: 'Only a small number of observable issues were detected.' };
  return { score, label: 'No strong slop signals', summary: 'Few or no measurable content-quality issues were detected. This does not establish human authorship.' };
}

export function fixSuggestion(findings: Finding[]): string {
  const scored = findings.filter((finding) => finding.points > 0);
  if (!scored.length) return 'No scored content-quality issue needs fixing. Review any zero-point SEO notes separately.';
  const top = [...scored].sort((a, b) => b.points - a.points)[0];
  const map: Record<string, string> = {
    'copy-cliche': 'Replace broad marketing language with specific, verifiable product details.',
    'copy-placeholder': 'Replace or remove the unfinished placeholder content.',
  };
  return map[top.id] ?? `Review the highest-impact issue first: ${top.title.toLowerCase()}.`;
}
