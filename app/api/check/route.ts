import { NextRequest } from 'next/server';
import { generateGatewayText } from '@/lib/ai-gateway';
import { safeFetchPage } from '@/lib/safe-fetch';
import { analyzeHtml, fixSuggestion, scoreFindings, verdictFor } from '@/lib/analyze';
import { recommendations } from '@/lib/recommend';
import { siteHostLabel } from '@/lib/site/identity';
import { asString, clientIp, jsonErr, jsonOk, normalizeUrl, rateLimit, readJson } from '@/lib/api';

export const maxDuration = 30;

async function fetchHtml(url: string): Promise<{ html: string; text: string; title: string | null }> {
  const { html } = await safeFetchPage(url);
  const title = html.match(/<title[^>]*>([^<]{1,120})<\/title>/i)?.[1]?.trim() ?? null;
  const text = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .slice(0, 60000);
  return { html: html.slice(0, 600000), text, title };
}

function screenshotFor(url: string): string {
  return `https://image.thum.io/get/width/1200/crop/900/noanimate/${encodeURIComponent(url)}`;
}

async function generateAiAnalysis(host: string, title: string | null, score: number, findings: ReturnType<typeof analyzeHtml>['findings']): Promise<string | null> {
  const evidence = findings.slice(0, 10).map((finding) => finding.title + ': ' + finding.note).join('\n');
  const result = await generateGatewayText([
    {
      role: 'system',
      content: 'You are an expert website quality auditor. Give a concise, evidence-based analysis of the observable content and structure. Mention the strongest signals, one uncertainty, and the most useful next step. Do not claim certainty from heuristics alone or infer authorship. Return three short paragraphs in plain text.',
    },
    {
      role: 'user',
      content: 'Site: ' + host + '\nTitle: ' + (title || 'Unknown') + '\nObservable issue score: ' + score + '/100\nEvidence:\n' + (evidence || 'No suspicious signals detected.'),
    },
  ], { timeoutMs: 7_000, maxTokens: 280 });
  return result.content;
}

export async function POST(req: NextRequest) {
  try {
    const rate = await rateLimit(`check:${clientIp(req)}`, 20);
    if (rate.unavailable) return jsonErr('Rate limiting service is temporarily unavailable.', 503);
    if (!rate.allowed) return jsonErr('Too many checks right now. Try again in a minute.', 429);
    const body = await readJson(req);
    const url = normalizeUrl(asString(body.url, 2048));
    const host = siteHostLabel(new URL(url).hostname);
    const { html, text, title } = await fetchHtml(url);
    const { findings, goodMarks } = analyzeHtml(html, text);
    const score = scoreFindings(findings);
    const aiAnalysis = await generateAiAnalysis(host, title, score, findings);
    return jsonOk({
      host,
      findings,
      goodMarks,
      score,
      verdict: verdictFor(score),
      screenshotUrl: screenshotFor(url),
      pageTitle: title,
      aiAnalysis,
      fix: fixSuggestion(findings),
      plan: recommendations(findings),
      checkedAt: new Date().toISOString(),
    });
  } catch (err: unknown) {
    return jsonErr(err instanceof Error ? err.message : 'Check failed. Try another URL.');
  }
}
