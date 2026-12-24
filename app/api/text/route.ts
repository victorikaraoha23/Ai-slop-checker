import { NextRequest } from 'next/server';
import { analyzeText, quickScore } from '@/lib/text/ensemble';
import { generateGatewayText } from '@/lib/ai-gateway';
import { asString, clientIp, jsonErr, jsonOk, rateLimit, readJson } from '@/lib/api';

export const maxDuration = 30;
const MAX_TEXT = 100_000;

export async function POST(req: NextRequest) {
  try {
    const rate = await rateLimit(`text:${clientIp(req)}`, 40);
    if (rate.unavailable) return jsonErr('Rate limiting service is temporarily unavailable.', 503);
    if (!rate.allowed) return jsonErr('Too many requests. Slow down for a minute.', 429);
    const body = await readJson(req);

    // Batch snippet mode (extension API).
    if (Array.isArray(body.snippets)) {
      const out = (body.snippets as Array<{ id?: unknown; text?: unknown }>)
        .slice(0, 20)
        .map((s, i) => {
          const q = quickScore(asString(s?.text, 4000));
          return { id: typeof s?.id === 'string' ? s.id : `snippet-${i}`, ...q, confidence: 'low' };
        });
      return jsonOk({ results: out });
    }

    const text = asString(body.text, MAX_TEXT);
    if (text.trim().length < 50) {
      return jsonErr('Paste at least ~50 characters for a more useful heuristic review.');
    }
    const mode = body.mode === 'quick' ? 'quick' : 'full';
    if (mode === 'quick') {
      return jsonOk({ mode, ...quickScore(text) });
    }
    const analysis = analyzeText(text);
    const ai = await generateGatewayText([
      { role: 'system', content: 'Review writing quality, not authorship. Identify generic or vague wording, unsupported claims, repetition, and missing concrete detail. Never claim text is AI-written or human-written. Give a short assessment and up to three practical edits, using only the supplied text.' },
      { role: 'user', content: 'Heuristic writing signals: ' + analysis.verdict + ', score ' + analysis.score + '/100, confidence ' + analysis.confidence + '.\nText sample:\n' + text.slice(0, 8_000) },
    ], { timeoutMs: 6_000, maxTokens: 240 });
    return jsonOk({ mode, ...analysis, aiAnalysis: ai.content, aiAnalysisStatus: ai.status });
  } catch {
    return jsonErr('Text analysis failed.', 500);
  }
}
