import { NextRequest } from 'next/server';
import { getOpenRouterConfig } from '@/lib/env';
import { safeFetchPage } from '@/lib/safe-fetch';
import { analyzeHtml } from '@/lib/analyze';
import { detectBuilders, siteVerdict } from '@/lib/site/fingerprints';
import { analyzeText } from '@/lib/text/ensemble';
import { recommendations } from '@/lib/recommend';
import { jsonErr, jsonOk, normalizeUrl, rateLimit, readJson, clientIp, asString, readBoundedJsonResponse } from '@/lib/api';

export const maxDuration = 30;


function mainContent(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<nav[\s\S]*?<\/nav>/gi, ' ')
    .replace(/<footer[\s\S]*?<\/footer>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 20_000);
}

async function generateAiAnalysis(host: string, score: number, findings: ReturnType<typeof analyzeHtml>['findings'], text: ReturnType<typeof analyzeText> | null): Promise<string | null> {
  const config = getOpenRouterConfig();
  if (!config) return null;
  try {
    const evidence = findings.slice(0, 8).map((f) => `${f.title}: ${f.note}`).join('\\n');
    const copy = text ? `Copy classifier: ${text.verdict}, ${text.score}/100 (${text.confidence} confidence).` : 'No meaningful copy sample.';
    const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST', signal: AbortSignal.timeout(12_000),
      headers: { Authorization: `Bearer ${config.apiKey}`, 'Content-Type': 'application/json', 'HTTP-Referer': 'https://ai-slop-checker.vercel.app', 'X-Title': 'slopcheck' },
      body: JSON.stringify({
        model: config.model,
        messages: [
          { role: 'system', content: 'You are an expert web design auditor. Write 3 short plain-text paragraphs: your evidence-based conclusion, the strongest signals, and one practical next step. Treat heuristic scores as clues, not proof. Do not use markdown headings.' },
          { role: 'user', content: `Site: ${host}\nDesign score: ${score}/100\n${copy}\nEvidence:\n${evidence || 'No suspicious design signals.'}` },
        ], temperature: 0.2, max_tokens: 280,
      }),
    });
    if (!res.ok) return null;
    const data = await readBoundedJsonResponse(res) as { choices?: Array<{ message?: { content?: unknown } }> };
    const output = data?.choices?.[0]?.message?.content;
    return typeof output === 'string' && output.trim() ? output.trim().slice(0, 1800) : null;
  } catch { return null; }
}

export async function POST(req: NextRequest) {
  try {
    const rate = await rateLimit(`site:${clientIp(req)}`, 20);
    if (rate.unavailable) return jsonErr('Rate limiting service is temporarily unavailable.', 503);
    if (!rate.allowed) return jsonErr('Too many scans right now. Try again in a minute.', 429);
    const body = await readJson(req);
    const url = normalizeUrl(asString(body.url, 2048));
    const host = new URL(url).hostname.replace(/^www\./, '');
    const includeText = body.include_text !== false;

    const { html, headers, url: finalUrl } = await safeFetchPage(url);
    const builders = detectBuilders(html, headers);
    const { findings, goodMarks } = analyzeHtml(html);
    const points = findings.reduce((s, f) => s + f.points, 0);
    const designScore = Math.max(0, Math.min(100, points));

    let textAnalysis: ReturnType<typeof analyzeText> | null = null;
    if (includeText) {
      const copy = mainContent(html);
      if (copy.split(/\s+/).length >= 12) textAnalysis = analyzeText(copy);
    }

    const aiAnalysis = await generateAiAnalysis(host, designScore, findings, textAnalysis);

    return jsonOk({
      host,
      url: finalUrl,
      site: { builders, verdict: siteVerdict(builders) },
      design: { score: designScore, findings, goodMarks },
      text: textAnalysis,
      aiAnalysis,
      plan: recommendations(findings),
      checkedAt: new Date().toISOString(),
    });
  } catch (err: unknown) {
    return jsonErr(err instanceof Error ? err.message : 'Site scan failed.');
  }
}
