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
  SP: 'If the wording feels generic, replace it with concrete details that fit your audience and brand voice.',
  BU: 'Review sentence rhythm for readability; do not vary sentence length mechanically.',
  VO: 'Use precise terminology where it improves clarity; some repetition is useful for consistency.',
  EC: 'Check repeated phrases for accidental duplication; preserve repetition when it is intentional or clarifying.',
  RU: 'Match reading level and terminology to the intended audience; consistency is not evidence of AI writing.',
  PX: 'Remove filler only when it obscures meaning; common words are normal and necessary.',
  SA: 'Use lists, punctuation and transitions when they help readers navigate the content.',
  SE: 'Check whether the tone is appropriate for the subject; sentiment uniformity alone is not a quality defect.',
};

export function engineTip(code: string): string {
  return ENGINE_TIPS[code] ?? 'Rewrite this passage in your own voice and reread it aloud.';
}
