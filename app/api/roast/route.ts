import { NextRequest } from 'next/server';
import { generateGatewayText } from '@/lib/ai-gateway';
import { asString, clientIp, jsonErr, jsonOk, rateLimit, readJson } from '@/lib/api';

export const maxDuration = 30;

export async function POST(req: NextRequest) {
  try {
    // This endpoint spends money on an LLM call — keep it tight.
    const rate = await rateLimit(`roast:${clientIp(req)}`, 8);
    if (rate.unavailable) return jsonErr('Rate limiting service is temporarily unavailable.', 503);
    if (!rate.allowed) return jsonErr('The critic is on a break. Try again in a minute.', 429);
    const body = await readJson(req);
    const rawFindings = Array.isArray(body.findings) ? body.findings : [];
    const findings = rawFindings.slice(0, 10).map((f) => ({
      title: asString((f as { title?: unknown })?.title, 80) || 'finding',
      roast: asString((f as { roast?: unknown })?.roast, 200),
    }));
    const host = asString(body.host, 80) || 'this site';
    const score = typeof body.score === 'number' && Number.isFinite(body.score) ? body.score : 0;

    const summary = findings.map((f) => '- ' + f.title + ': ' + f.roast).join('\n');
    const result = await generateGatewayText([
      { role: 'system', content: 'You are a funny but useful website design critic. Write one or two concise sentences based only on the supplied findings. No preamble or lists.' },
      { role: 'user', content: 'Site: ' + host + ' (observable issue score ' + score + '/100).\n' + summary },
    ], { timeoutMs: 6_000, maxTokens: 140 });
    return jsonOk({ opinion: result.content?.slice(0, 500) ?? null, disabled: result.status === 'not_configured' });
  } catch {
    return jsonOk({ opinion: null, disabled: false });
  }
}
