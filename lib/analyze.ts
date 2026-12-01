import type { Finding, GoodMark, Verdict } from './types';

interface HtmlSignals {
  html: string;
  text: string;
}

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

const AI_TELL_EMOJIS = ['🚀','✨','🌟','💡','🎯','🔥','⚡','🤖','💪','🌈','👋','🎉'];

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
  const text = (pageText ?? stripTags(html)).slice(0, 60_000);
  const textLower = text.toLowerCase();
  const findings: Finding[] = [];
  const goodMarks: GoodMark[] = [];
  const sig: HtmlSignals = { html, text };

  // Only observable content defects and page-structure checks contribute findings.
  // Framework, font, color, gradient, radius, icon and layout preferences are not
  // reliable evidence of AI generation or poor design, so they are not scored.
  detectCopy(findings, goodMarks, textLower, text);
  detectSeoHygiene(sig, findings, goodMarks);

  return { findings, goodMarks };
}

function stripTags(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ');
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
      points: 2,
      roast: 'A lot of familiar marketing language. Give the copy more concrete detail.',
      note: `Found ${hits.length} distinct stock phrases. These are weak style signals, not evidence that AI wrote the page.`,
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

function readTagAttributes(tag: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const pattern = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*(?:=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>\x60]+)))?/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(tag))) {
    const name = match[1].toLowerCase();
    if (name !== 'meta' && !(name in attrs)) attrs[name] = match[2] ?? match[3] ?? match[4] ?? '';
  }
  return attrs;
}

function detectSeoHygiene(sig: HtmlSignals, findings: Finding[], good: GoodMark[]) {
  // Inspect document markup, not scripts, styles or comments that may contain
  // strings resembling HTML. These checks are advisory and never affect slop score.
  const visibleMarkup = sig.html
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<script\b[\s\S]*?<\/script\s*>/gi, ' ')
    .replace(/<style\b[\s\S]*?<\/style\s*>/gi, ' ');
  const tags = visibleMarkup.match(/<meta\b[^>]*>/gi) ?? [];
  const hasUsefulDescription = tags.some((tag) => {
    const attrs = readTagAttributes(tag);
    return attrs.name?.toLowerCase() === 'description' && Boolean(attrs.content?.trim());
  });
  if (!hasUsefulDescription) {
    push(findings, {
      id: 'seo-desc',
      category: 'layout',
      title: 'SEO: Add a page description',
      points: 0,
      roast: 'Search snippets could use a deliberate summary.',
      note: 'No non-empty meta description was found in the fetched HTML. Search engines may generate their own snippet; this is an optimization opportunity, not a ranking penalty.',
      evidence: [{ label: 'No non-empty meta[name="description"] in fetched markup' }],
    });
  }

  const h1Count = countMatches(visibleMarkup.toLowerCase(), /<h1(?:\s|>)/g);
  if (h1Count === 0) {
    push(findings, {
      id: 'seo-h1',
      category: 'layout',
      title: 'SEO: No primary H1 detected',
      points: 0,
      roast: 'Give the main page topic a clear, visible heading.',
      note: 'No H1 start tag was found in the fetched HTML. Client-rendered content may not be present in this server response, so verify the rendered page before treating this as a confirmed issue.',
      evidence: [{ label: 'No <h1> element in fetched HTML' }],
    });
  } else {
    good.push({ title: 'Primary heading detected', note: `Found ${h1Count} H1 element(s) in the fetched HTML. Multiple H1s are not automatically an error; check that the heading hierarchy is meaningful.` });
  }

  const titleMatch = visibleMarkup.match(/<title\b[^>]*>([\s\S]*?)<\/title\s*>/i);
  const titleText = titleMatch?.[1]?.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim() ?? '';
  if (titleText.length >= 5 && !/^(untitled|my (?:v0|next|react|vite) app|new (?:project|app))$/i.test(titleText)) {
    good.push({ title: 'Page title present', note: 'A non-empty document title was found.' });
  }
}

export function scoreFindings(findings: Finding[]): number {
  const raw = findings.reduce((sum, f) => sum + f.points, 0);
  return Math.max(0, Math.min(100, Math.round(raw)));
}

export function verdictFor(score: number): Verdict {
  if (score >= 75) return { score, label: 'Certified slop', summary: 'Peak machine-made. A museum piece of generator defaults.' };
  if (score >= 55) return { score, label: 'Sloppy with confidence', summary: 'Strong robot accent. A human was present but outvoted.' };
  if (score >= 35) return { score, label: 'Mildly slopped', summary: 'Some generator habits showing. Salvageable with taste.' };
  if (score >= 15) return { score, label: 'Mostly human', summary: 'A few suspicious tics, but a pulse is detectable.' };
  return { score, label: 'Suspiciously hand-made', summary: 'Barely any generator fingerprints. Did a human do this? Show-off.' };
}

export function fixSuggestion(findings: Finding[]): string {
  if (!findings.length) return 'Keep doing whatever delightfully unhinged thing you are doing.';
  const top = [...findings].sort((a, b) => b.points - a.points)[0];
  const map: Record<string, string> = {
    'framework-next': 'delete the starter README energy -- ship one opinionated section.',
    'framework-tailwind': 'lock one radius, one shadow, one palette -- then delete the rest.',
    'color-gradient': 'kill the purple fog and pick a color that means something.',
    'copy-cliche': 'rewrite the hero without delve, unlock, or seamless. Banned words jar.',
    'layout-hero': 'break the badge-headline-buttons script. Left-align something.',
    'layout-round': 'pick one corner radius and commit like an adult.',
    'type-shout': 'unbold two headings and let size do the talking.',
  };
  return map[top.id] ?? `fix the worst offender first: ${top.title.toLowerCase()}.`;
}
