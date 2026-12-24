import { getOpenRouterConfig } from '@/lib/env';
import { readBoundedJsonResponse } from '@/lib/api';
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
  let config: ReturnType<typeof getOpenRouterConfig>;
  try {
    config = getOpenRouterConfig();
  } catch {
    return { status: 'provider_error', content: null };
  }
  if (!config) return { status: 'not_configured', content: null };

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

  let response: Response;
  try {
    response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      signal: AbortSignal.timeout(8_000),
      headers: {
        Authorization: 'Bearer ' + config.apiKey,
        'Content-Type': 'application/json',
        'HTTP-Referer': 'https://ai-slop-checker-five.vercel.app',
        'X-Title': 'AI Slop Checker',
      },
      body: JSON.stringify({
        model: config.model,
        messages: [
          {
            role: 'system',
            content: [
              'You are a rigorous website quality auditor.',
              'Write three concise paragraphs: overall assessment, the most consequential issues and strengths, and the next practical actions.',
              'Use only the supplied scan evidence and page copy. Do not invent facts, claim to have visited pages, or imply unscanned pages were audited.',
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
              'Extracted visible page copy (sample, may be incomplete):\n' + (pageCopy || 'No usable page copy was extracted.'),
            ].join('\n\n'),
          },
        ],
        temperature: 0.2,
        max_tokens: 420,
      }),
    });
  } catch (error) {
    return {
      status: error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')
        ? 'timed_out'
        : 'provider_error',
      content: null,
    };
  }

  if (!response.ok) return { status: 'provider_error', content: null };

  try {
    const payload = await readBoundedJsonResponse(response) as {
      choices?: Array<{ message?: { content?: unknown } }>;
    };
    const output = payload?.choices?.[0]?.message?.content;
    if (typeof output !== 'string') return { status: 'invalid_response', content: null };
    const content = output.trim().slice(0, 2_400);
    if (content.length < 40) return { status: 'invalid_response', content: null };
    return { status: 'available', content };
  } catch (error) {
    return {
      status: error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')
        ? 'timed_out'
        : 'invalid_response',
      content: null,
    };
  }
}
