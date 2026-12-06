import { getOpenRouterConfig } from '@/lib/env';
import { readBoundedJsonResponse } from '@/lib/api';
import type { AggregatedFinding } from './report';
import type { analyzeText } from '@/lib/text/ensemble';

type TextAnalysis = ReturnType<typeof analyzeText>;

/** Generate the optional narrative layer without coupling it to scan orchestration. */
export async function generateAiAnalysis(
  host: string,
  score: number,
  findings: AggregatedFinding[],
  text: TextAnalysis | null,
  coverage: string,
): Promise<string | null> {
  const config = getOpenRouterConfig();
  if (!config) return null;
  try {
    const evidence = findings.slice(0, 8)
      .map((finding) => finding.title + ' (found on ' + finding.affectedPages + ' pages): ' + finding.note)
      .join('\\n');
    const copy = text
      ? 'Experimental writing-style index: ' + text.verdict + ', ' + text.score + '/100 (always low confidence; not an authorship probability).'
      : 'No meaningful copy sample.';
    const response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      signal: AbortSignal.timeout(3_500),
      headers: {
        Authorization: 'Bearer ' + config.apiKey,
        'Content-Type': 'application/json',
        'HTTP-Referer': 'https://ai-slop-checker-five.vercel.app',
        'X-Title': 'slopcheck',
      },
      body: JSON.stringify({
        model: config.model,
        messages: [
          {
            role: 'system',
            content: 'You are an expert website quality auditor. Write 3 short plain-text paragraphs: an evidence-based conclusion, the strongest observable issues, and one practical next step. Never infer whether content was written by a human or AI. The experimental writing-style index is not an authorship test or probability. Do not use markdown headings. Respect the stated page coverage and do not imply that unscanned pages were audited.',
          },
          {
            role: 'user',
            content: 'Site: ' + host + '\\nObservable issue score: ' + score + '/100\\nCoverage: ' + coverage + '\\n' + copy + '\\nEvidence:\\n' + (evidence || 'No scored design/content findings.'),
          },
        ],
        temperature: 0.2,
        max_tokens: 280,
      }),
    });
    if (!response.ok) return null;
    const payload = await readBoundedJsonResponse(response) as { choices?: Array<{ message?: { content?: unknown } }> };
    const output = payload?.choices?.[0]?.message?.content;
    return typeof output === 'string' && output.trim() ? output.trim().slice(0, 1800) : null;
  } catch {
    return null;
  }
}
