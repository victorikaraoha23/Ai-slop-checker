import { generateGatewayText } from '@/lib/ai-gateway';
import type { AggregatedFinding, AggregatedGoodMark } from './report';
import type { analyzeText } from '@/lib/text/ensemble';

type TextAnalysis = ReturnType<typeof analyzeText>;

export type AiAnalysisStatus =
  | 'available'
  | 'not_configured'
  | 'timed_out'
  | 'provider_error'
  | 'invalid_response';

export interface AiAnalysisResult {
  status: AiAnalysisStatus;
  content: string | null;
}

/**
 * Generate an evidence-grounded interpretation of the scanned pages.
 * Provider failures never fail an otherwise successful website scan.
 */
export async function generateAiAnalysis(
  host: string,
  score: number,
  findings: AggregatedFinding[],
  goodMarks: AggregatedGoodMark[],
  text: TextAnalysis | null,
  coverage: string,
  pageCopy: string,
): Promise<AiAnalysisResult> {

  const evidence = findings.slice(0, 10).map((finding) => {
    const locations = finding.sampleUrls.slice(0, 2).join(', ');
    const details = finding.evidence.slice(0, 3).map((item) =>
      item.label + (item.detail ? ': ' + item.detail : ''),
    ).join('; ');
    return [
      finding.title + ' (on ' + finding.affectedPages + ' pages)',
      finding.note,
      details,
      locations ? 'URLs: ' + locations : '',
    ].filter(Boolean).join(' — ');
  }).join('\n');
  const positives = goodMarks.slice(0, 6)
    .map((mark) => mark.title + ': ' + mark.note + ' (on ' + mark.affectedPages + ' pages)')
    .join('\n');
  const copy = text
    ? 'Experimental writing-style signals: ' + text.verdict + ', ' + text.score + '/100, ' + text.confidence + ' confidence. This is not an authorship probability.'
    : 'The heuristic writing-style analysis did not have enough copy to run.';

  const result = await generateGatewayText([
    {
      role: 'system',
      content: [
        'You are a rigorous website quality auditor.',
        'Assess SEO hygiene, answer-engine context, content clarity and specificity, site structure, pricing information when relevant, trust signals, and conversion UX. Write three concise paragraphs: overall assessment, the most consequential issues and strengths, and the next practical actions.',
        'Use only the supplied scan evidence, scanned URLs, and page copy. Do not invent facts, claim to have visited pages, or imply unscanned pages were audited. If pricing, contact, policy, or trust information is not present in the scanned excerpts, say it was not found in the scanned evidence rather than claiming the site lacks it.',
        'Distinguish observed facts from interpretation. Mention specific URLs or evidence labels when useful.',
        'Never claim that text was written by AI or a human. The writing-style score is an uncalibrated heuristic, not an authorship test.',
        'If evidence is sparse, say so plainly. Do not inflate the severity of zero-point informational findings.',
        'Use plain text without headings or markdown.',
      ].join(' '),
    },
    {
      role: 'user',
      content: [
        'Website: ' + host,
        'Observable issue score: ' + score + '/100 (higher means more issues were detected; it is not a quality score).',
        'Coverage: ' + coverage,
        copy,
        'Detected issues:\n' + (evidence || 'No issue findings were recorded.'),
        'Positive signals:\n' + (positives || 'No positive signals were recorded.'),
        'Visible text excerpts from every successfully scanned page (limited excerpt per page):\n' + (pageCopy || 'No usable page copy was extracted.'),
      ].join('\n\n'),
    },
  ], { timeoutMs: 5_000, maxTokens: 420 });

  return { status: result.status, content: result.content };
}
