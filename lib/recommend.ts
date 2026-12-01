import type { Finding } from './types';

/* ------------------------------------------------------------------ *
 * "How do I fix this?" — every detector maps to a concrete, ranked
 * improvement. Shown as an Improvement Plan next to each verdict so
 * users leave knowing exactly what to change, not just what stings.
 * ------------------------------------------------------------------ */

export interface Recommendation {
  findingId: string;
  title: string;
  /** Concrete, do-this action. */
  fix: string;
  /** Rough effort, shown as a chip. */
  effort: 'quick' | 'moderate' | 'project';
  points: number;
}

const FIXES: Record<string, [string, Recommendation['effort']]> = {
  'copy-cliche': ['Replace broad marketing language with specific product details, concrete outcomes and verifiable claims. Do not rewrite copy solely to avoid individual buzzwords.', 'moderate'],
  'copy-placeholder': ['Replace the detected draft marker with final, accurate content or remove the unfinished section.', 'quick'],
  'seo-desc': ['Write a concise, page-specific summary for search snippets. This is an optimization opportunity, not a guaranteed ranking factor.', 'quick'],
  'seo-h1': ['If the page has a clear primary topic, add a descriptive visible heading. Confirm the rendered page first if it uses client-side rendering.', 'quick'],
};

/** Ranked, de-duplicated improvement plan for a set of findings. */
export function recommendations(findings: Finding[], limit = 6): Recommendation[] {
  const seen = new Set<string>();
  const out: Recommendation[] = [];
  const sorted = [...findings].sort((a, b) => b.points - a.points);
  for (const f of sorted) {
    if (seen.has(f.id)) continue;
    seen.add(f.id);
    const mapped = FIXES[f.id];
    if (mapped) {
      out.push({ findingId: f.id, title: f.title, fix: mapped[0], effort: mapped[1], points: f.points });
    } else {
      out.push({ findingId: f.id, title: f.title, fix: `Address "${f.title}" — ${f.note}`, effort: 'moderate', points: f.points });
    }
    if (out.length >= limit) break;
  }
  return out;
}

/** Per-engine writing tips for the text/document labs. */
const ENGINE_TIPS: Record<string, string> = {
  SP: 'Cut stock phrases (delve, seamless, unlock). Replace each with the plain, specific word.',
  BU: 'Vary sentence length — drop a 4-word sentence between long ones to break the metronome.',
  VO: 'Stop reusing the same nouns; name concrete things instead of "solution / platform / approach".',
  EC: 'Rewrite repeated openers (starting three sentences with "The…"). Merge duplicated n-grams.',
  RU: 'Let one paragraph read plainly and another get technical — flattening registers is the tell.',
  PX: 'Swap filler ("various", "numerous", "it is important to note") for specifics.',
  SA: 'Break up the listicles, em-dash chains and "furthermore / in conclusion" scaffolding.',
  SE: 'Add a real opinion or caveat somewhere — uniformly positive prose reads machine-made.',
};

export function engineTip(code: string): string {
  return ENGINE_TIPS[code] ?? 'Rewrite this passage in your own voice and reread it aloud.';
}
