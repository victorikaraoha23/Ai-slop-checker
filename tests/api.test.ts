import { NextRequest } from 'next/server';
import { POST as checkRoute } from '../app/api/check/route';
import { POST as site } from '../app/api/site/route';
import { POST as text } from '../app/api/text/route';
import { POST as docs } from '../app/api/docs/route';
import { POST as roast } from '../app/api/roast/route';
import { POST as image } from '../app/api/image/route';
import { isBlockedIpAddress, safeFetchPage } from '../lib/safe-fetch';
import { rateLimit } from '../lib/api';
import { normalizeUrl, isPrivateHost } from '../lib/api-url';
import { readBoundedJsonResponse, readJsonStrict, ApiRequestError } from '../lib/api-payload';
import { analyzeHtml } from '../lib/analyze';
import { verifyQStashRequest } from '../lib/site/qstash';
import { getSiteDatabase } from '../lib/site/db';

const AI_TEXT = `Delve into the future of seamless productivity. Our cutting-edge, all-in-one platform empowers teams to unlock next-level results. Furthermore, it is important to note that leveraging robust innovation has never been easier. In conclusion, this game-changer will supercharge your workflow like never before. Additionally, the seamless interface elevates every interaction. Moreover, our revolutionary approach streamlines success. Lastly, unlock your potential today.`;

// Small, deterministic document fixtures are embedded so CI does not depend
// on files being manually created under /tmp on a developer machine.
const DOCUMENT_FIXTURES = {
  pdf: 'JVBERi0xLjQKMSAwIG9iago8PCAvVHlwZSAvQ2F0YWxvZyAvUGFnZXMgMiAwIFIgPj4KZW5kb2JqCjIgMCBvYmoKPDwgL1R5cGUgL1BhZ2VzIC9LaWRzIFszIDAgUl0gL0NvdW50IDEgPj4KZW5kb2JqCjMgMCBvYmoKPDwgL1R5cGUgL1BhZ2UgL1BhcmVudCAyIDAgUiAvTWVkaWFCb3ggWzAgMCA2MTIgNzkyXSAvUmVzb3VyY2VzIDw8IC9Gb250IDw8IC9GMSA0IDAgUiA+PiA+PiAvQ29udGVudHMgNSAwIFIgPj4KZW5kb2JqCjQgMCBvYmoKPDwgL1R5cGUgL0ZvbnQgL1N1YnR5cGUgL1R5cGUxIC9CYXNlRm9udCAvSGVsdmV0aWNhID4+CmVuZG9iago1IDAgb2JqCjw8IC9MZW5ndGggMzY0ID4+CnN0cmVhbQpCVCAvRjEgMTAgVGYgNTAgNzUwIFRkIChUaGlzIGRvY3VtZW50IGNvbnRhaW5zIGEgcmVwcmVzZW50YXRpdmUgc2FtcGxlIHBhcmFncmFwaCBmb3IgdGVzdGluZyB0aGUgZG9jdW1lbnQgZXh0cmFjdGlvbiBwaXBlbGluZS4pIFRqIDAgLTE0IFRkIChJdCB2ZXJpZmllcyB0aGF0IHVwbG9hZGVkIGNvbnRlbnQgaXMgZXh0cmFjdGVkIGNvbnNpc3RlbnRseSBhbmQgcGFzc2VkIHRocm91Z2ggdGhlIGVpZ2h0IGFuYWx5c2lzIGVuZ2luZXMuKSBUaiAwIC0xNCBUZCAoVGhlIHB1cnBvc2UgaXMgdG8gZW5zdXJlIHJlcGVhdGFibGUgYXV0b21hdGVkIGNoZWNrcyBpbiB0aGUgY29udGludW91cyBpbnRlZ3JhdGlvbiBlbnZpcm9ubWVudC4pIFRqIEVUCmVuZHN0cmVhbQplbmRvYmoKeHJlZgowIDYKMDAwMDAwMDAwMCA2NTUzNSBmIAowMDAwMDAwMDA5IDAwMDAwIG4gCjAwMDAwMDAwNTggMDAwMDAgbiAKMDAwMDAwMDExNSAwMDAwMCBuIAowMDAwMDAwMjQxIDAwMDAwIG4gCjAwMDAwMDAzMTEgMDAwMDAgbiAKdHJhaWxlcgo8PCAvU2l6ZSA2IC9Sb290IDEgMCBSID4+CnN0YXJ0eHJlZgo3MjYKJSVFT0Y=',
  docx: 'UEsDBBQAAAAIAJqOfl3MVIwQ4AAAAJwBAAATAAAAW0NvbnRlbnRfVHlwZXNdLnhtbH2Qy07DMBBFf8XyFsUTukAIJekCyhJYlA+w7Eli4Zc8bil/z6QtXaDC0r6PM7rd+hC82GMhl2Ivb1UrBUaTrItTL9+3z829XA/d9isjCbZG6uVca34AIDNj0KRSxsjKmErQlZ9lgqzNh54QVm17BybFirE2demQQ/eEo975KjYH/j5hC3qS4vFkXFi91Dl7Z3RlHfbR/qI0Z4Li5NFDs8t0wwYJVwmL8jfgnHvlHYqzKN50qS86sAs+U7Fgk9kFTqr/a67cmcbRGbzkl7ZckkEiHjh4dVGCdvHnfjjOPXwDUEsDBBQAAAAIAJqOfl02V97cogAAABgBAAALAAAAX3JlbHMvLnJlbHONzzsOwjAMBuCrRN6pCwNCqGkXhNQVlQNEiZtGNA8l4XV7MjBQxMBo+/dnuekedmY3isl4x2Fd1cDISa+M0xzOw3G1g65tTjSLXBJpMiGxsuIShynnsEdMciIrUuUDuTIZfbQilzJqDEJehCbc1PUW46cBS5P1ikPs1RrY8Az0j+3H0Ug6eHm15PKPE1+JIouoKXO4+6hQvdtVYQHbBhcvti9QSwMEFAAAAAgAmo5+XUjOYqtBAQAABQIAABEAAAB3b3JkL2RvY3VtZW50LnhtbEVRMW7DMAz8CuG9dtqhKIIk3Qp065A+gJEZS6gtCiSdxL8v5RTNQkFH8Y532r3fphEuJJo475vndtMA5cB9ysO++T5+PL01oIa5x5Ez7ZuFtHk/7K7bnsM8UTZwgqzb676JZmXbdRoiTagtF8reO7NMaH6Vobuy9EU4kKrzT2P3stm8dhOm3FTKE/dLPUstUosdjjEp/GsFzuavFRCEipA6iJYuBIpTGQkKCg6CJYLrgpGaC4FFenDQzQSDuV8oqdCYMrXwaTWEdE6k/hoN5jIy9tSvknXM1/ibvIOatOLjAh6O66o6blF4HuIqSGmI5k0cF63DeXAlbeHovTJLYaVKauwtnYWqI0LDk9vA2dhTq0qRwo9CyitnXSblmeeKGLnT1QflSxLO1V6762pstcpa1zCVgn1JtwL3lLvHDx5+AVBLAQIUAxQAAAAIAJqOfl3MVIwQ4AAAAJwBAAATAAAAAAAAAAAAAACAAQAAAABbQ29udGVudF9UeXBlc10ueG1sUEsBAhQDFAAAAAgAmo5+XTZX3tyiAAAAGAEAAAsAAAAAAAAAAAAAAIABEQEAAF9yZWxzLy5yZWxzUEsBAhQDFAAAAAgAmo5+XUjOYqtBAQAABQIAABEAAAAAAAAAAAAAAIAB3AEAAHdvcmQvZG9jdW1lbnQueG1sUEsFBgAAAAADAAMAuQAAAEwDAAAAAA==',
};

function jsonReq(obj: unknown): NextRequest {
  return new NextRequest('http://localhost/api/x', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(obj),
  });
}

let pass = 0;
let fail = 0;
async function check(name: string, cond: boolean, extra = '') {
  if (cond) { pass++; console.log(`  ok - ${name}`); }
  else { fail++; console.log(`  FAIL - ${name} ${extra}`); }
}

async function shapeIsStandard(res: Response): Promise<{ ok: boolean; body: Record<string, unknown> }> {
  const body = (await res.json()) as Record<string, unknown>;
  const hasOk = typeof body.ok === 'boolean';
  if (hasOk && body.ok === true) return { ok: hasOk && 'data' in body, body };
  return { ok: hasOk && typeof body.error === 'string', body };
}

async function main() {
  // ---- deterministic HTML SEO regression tests ----
  console.log('html-seo-regressions');
  {
    const example = analyzeHtml('<!doctype html><html><head><title>Example Domain</title></head><body><h1>Example Domain</h1><p>For use in illustrative examples.</p></body></html>');
    check('Example Domain H1 is detected', !example.findings.some((f) => f.id === 'seo-h1') && example.goodMarks.some((m) => m.title === 'Primary heading detected'));
    const attributed = analyzeHtml('<html><body><h1 class="hero-title" id="main">A clear heading</h1></body></html>');
    check('H1 with attributes is detected', !attributed.findings.some((f) => f.id === 'seo-h1'));
    const customElement = analyzeHtml('<html><body><h1-widget>Not a heading</h1-widget></body></html>');
    check('custom h1-prefixed element is not counted as H1', customElement.findings.some((f) => f.id === 'seo-h1'));
    const singleQuotedMeta = analyzeHtml('<html><head><meta content="A useful summary" name=\'description\'></head><body><h1>Heading</h1></body></html>');
    check('single-quoted meta description is recognized', !singleQuotedMeta.findings.some((f) => f.id === 'seo-desc'));
    const malformed = analyzeHtml('<!doctype html><title>Malformed &amp; useful</title><meta name=description content=\'A useful summary\'><body><h1 class=hero>Visible &amp; clear</h1><script>document.write("<h1>Fake</h1>")</script><!-- <h1>comment</h1> --></body>');
    check('HTML5 parser recovers malformed markup and entities', !malformed.findings.some((f) => f.id === 'seo-desc' || f.id === 'seo-h1'));
    const hiddenHeading = analyzeHtml('<html><head><meta name="description" content="Summary"></head><body><h1 hidden>Invisible</h1><h1 aria-hidden="true">Also hidden</h1><h1 style="display:none">Hidden by style</h1></body></html>');
    check('hidden H1 elements do not satisfy visible heading check', hiddenHeading.findings.some((f) => f.id === 'seo-h1'));
    const ancestorHidden = analyzeHtml('<html><head><meta name="description" content="Summary"></head><body><section aria-hidden="true"><h1>Hidden ancestor heading</h1></section></body></html>');
    check('H1 inside a hidden ancestor is not counted', ancestorHidden.findings.some((f) => f.id === 'seo-h1'));
    const fakeMarkup = analyzeHtml('<html><head><script>const sample = "<meta name=description content=\'fake\'>";</script></head><body><h1>Real heading</h1></body></html>');
    check('markup-like strings in scripts are ignored', fakeMarkup.findings.some((f) => f.id === 'seo-desc') && !fakeMarkup.findings.some((f) => f.id === 'seo-h1'));
    check('SEO advisory findings do not inflate slop score', example.findings.every((f) => f.points === 0));
    const modernDesign = analyzeHtml('<html><head><title>Product</title><meta name="description" content="A useful product summary"></head><body><main class="flex grid rounded-2xl bg-gradient-to-r from-indigo-500 to-cyan-500"><h1>Product for teams</h1><p>Built with Next.js, Tailwind and Geist.</p><button>Get started</button></main></body></html>');
    check('popular frameworks and visual styles are not scored as slop', modernDesign.findings.every((finding) => finding.points === 0));
    const unfinished = analyzeHtml('<html><body><main><h1>Launch</h1><p>TODO: replace this with the final product description.</p></main></body></html>');
    check('actual placeholder content remains a scored finding', unfinished.findings.some((f) => f.id === 'copy-placeholder' && f.points > 0));
  }
  // ---- URL input normalization and private-host guards ----
  console.log('api-url');
  {
    check('URL normalization adds HTTPS to bare domains', normalizeUrl('example.com') === 'https://example.com/');
    check('URL normalization preserves explicit HTTP(S)', normalizeUrl('http://example.com/path') === 'http://example.com/path');
    check('private IPv4 ranges are rejected', ['127.0.0.1', '10.0.0.1', '192.168.1.1', '172.20.0.1', '169.254.1.1'].every(isPrivateHost));
    check('localhost and IPv6 loopback are rejected', isPrivateHost('localhost') && isPrivateHost('::1') && isPrivateHost('[::1]'));
    check('public hostnames are not classified as private', !isPrivateHost('example.com') && !isPrivateHost('172.15.0.1') && !isPrivateHost('172.32.0.1'));
    let blocked = false;
    try { normalizeUrl('http://127.0.0.1/admin'); } catch { blocked = true; }
    check('URL normalization blocks private network destinations', blocked);
    // Scheme rejection is enforced by the API route before normalization.
  }

  // ---- distributed/local rate-limit contract ----
  console.log('rate-limit');
  {
    const key = `api-test-rate-limit:${process.pid}`;
    const first = await rateLimit(key, 1, 60_000);
    const second = await rateLimit(key, 1, 60_000);
    check('rate limiter allows first request', first.allowed && !first.unavailable);
    check('rate limiter blocks request over limit', !second.allowed && !second.unavailable);
  }
  console.log('strict-request-json');
  {
    const valid = await readJsonStrict(jsonReq({ url: 'https://example.com' }));
    check('strict JSON reader accepts object body', valid.url === 'https://example.com');
    let invalidJson = false;
    try { await readJsonStrict(new NextRequest('http://localhost/api/x', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{bad json' })); }
    catch (error) { invalidJson = error instanceof ApiRequestError && error.code === 'INVALID_JSON' && error.status === 400; }
    check('strict JSON reader identifies malformed JSON', invalidJson);
    let invalidShape = false;
    try { await readJsonStrict(new NextRequest('http://localhost/api/x', { method: 'POST', body: '[]' })); }
    catch (error) { invalidShape = error instanceof ApiRequestError && error.code === 'INVALID_BODY'; }
    check('strict JSON reader rejects non-object JSON', invalidShape);
    let tooLarge = false;
    try { await readJsonStrict(new NextRequest('http://localhost/api/x', { method: 'POST', headers: { 'content-length': '300000' }, body: '{}' })); }
    catch (error) { tooLarge = error instanceof ApiRequestError && error.code === 'BODY_TOO_LARGE' && error.status === 413; }
    check('strict JSON reader identifies oversized bodies', tooLarge);
    let streamedTooLarge = false;
    try {
      await readJsonStrict(new NextRequest('http://localhost/api/x', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ value: 'x'.repeat(270_000) }),
      }));
    } catch (error) {
      streamedTooLarge = error instanceof ApiRequestError && error.code === 'BODY_TOO_LARGE' && error.status === 413;
    }
    check('strict JSON reader enforces byte limit when content-length is absent', streamedTooLarge);
  }

  console.log('bounded-provider-response');
  {
    const parsed = await readBoundedJsonResponse(new Response(JSON.stringify({ choices: [{ message: { content: 'ok' } }] })), 1024) as { choices: Array<{ message: { content: string } }> };
    check('bounded JSON reader parses valid provider response', parsed.choices[0].message.content === 'ok');
    let rejected = false;
    try { await readBoundedJsonResponse(new Response('x'.repeat(2048)), 1024); } catch { rejected = true; }
    check('bounded JSON reader rejects oversized provider response', rejected);
  }

  // ---- persistent scan infrastructure guards ----
  console.log('scan-infrastructure');
  {
    const previousCurrent = process.env.QSTASH_CURRENT_SIGNING_KEY;
    const previousNext = process.env.QSTASH_NEXT_SIGNING_KEY;
    process.env.QSTASH_CURRENT_SIGNING_KEY = 'test-current-signing-key';
    process.env.QSTASH_NEXT_SIGNING_KEY = 'test-next-signing-key';
    const verification = await verifyQStashRequest(new Request('https://example.test/api/site/worker', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ scanId: 'not-a-real-scan' }),
    }));
    check('QStash worker rejects unsigned messages', verification.configured && !verification.verified);
    const invalidSignature = await verifyQStashRequest(new Request('https://example.test/api/site/worker', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'upstash-signature': 'not-a-valid-jwt' },
      body: JSON.stringify({ scanId: 'not-a-real-scan' }),
    }));
    check('QStash worker rejects malformed signatures', invalidSignature.configured && !invalidSignature.verified);
    if (previousCurrent === undefined) delete process.env.QSTASH_CURRENT_SIGNING_KEY;
    else process.env.QSTASH_CURRENT_SIGNING_KEY = previousCurrent;
    if (previousNext === undefined) delete process.env.QSTASH_NEXT_SIGNING_KEY;
    else process.env.QSTASH_NEXT_SIGNING_KEY = previousNext;
  }
  {
    const previousDatabaseUrl = process.env.DATABASE_URL;
    delete process.env.DATABASE_URL;
    let rejected = false;
    try { getSiteDatabase(); } catch { rejected = true; }
    check('scan database fails closed when DATABASE_URL is missing', rejected);
    if (previousDatabaseUrl !== undefined) process.env.DATABASE_URL = previousDatabaseUrl;
  }

  // ---- /api/text ----
  console.log('api/text');
  {
    const res = await text(jsonReq({ text: AI_TEXT, mode: 'full' }));
    const { ok, body } = await shapeIsStandard(res);
    check('full mode standard shape', ok && res.status === 200);
    const data = body.data as { score: number; engines: unknown[]; mode: string };
    check('full mode returns score + 8 engines', typeof data.score === 'number' && data.engines.length === 8 && data.mode === 'full');
  }
  {
    const res = await text(jsonReq({ text: AI_TEXT, mode: 'quick' }));
    const { ok } = await shapeIsStandard(res);
    check('quick mode standard shape', ok && res.status === 200);
  }
  {
    const res = await text(jsonReq({ snippets: [{ id: 'a', text: AI_TEXT }, { id: 'b', text: 'hi there' }] }));
    const { ok, body } = await shapeIsStandard(res);
    const data = body.data as { results: Array<{ id: string; score: number }> };
    check('batch snippets shape', ok && Array.isArray(data.results) && data.results.length === 2);
  }
  {
    const res = await text(jsonReq({ text: 'too short' }));
    check('short text -> 400 + error string', res.status === 400, `got ${res.status}`);
    const { ok } = await shapeIsStandard(res);
    check('short text error envelope', ok);
  }
  {
    const oversized = new NextRequest('http://localhost/api/text', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text: 'x'.repeat(300_000) }),
    });
    const res = await text(oversized);
    check('oversized JSON body is bounded and rejected', res.status === 400, `got ${res.status}`);
  }
  {
    const res = await text(jsonReq({}));
    check('missing text -> 400', res.status === 400, `got ${res.status}`);
  }

  // ---- /api/site ----
  console.log('api/site');
  {
    const res = await site(jsonReq({ url: 'localhost:8080/admin' }));
    check('private host blocked -> 400', res.status === 400, `got ${res.status}`);
    const { ok } = await shapeIsStandard(res);
    check('block error envelope', ok);
  }
  {
    const res = await site(jsonReq({ url: '' }));
    check('empty url -> 400', res.status === 400, `got ${res.status}`);
  }
  {
    const res = await site(jsonReq({ url: 'ftp://example.com' }));
    check('non-http scheme rejected', res.status === 400, `got ${res.status}`);
  }

  // ---- safe outbound URL fetch ----
  console.log('safe-fetch');
  for (const target of [
    'http://127.0.0.1/',
    'http://10.0.0.1/',
    'http://192.168.1.1/',
    'http://169.254.169.254/latest/meta-data/',
    'http://[::1]/',
    'http://[fd00::1]/',
    'http://example.com:8081/',
  ]) {
    let rejected = false;
    try { await safeFetchPage(target); } catch { rejected = true; }
    check(`blocks unsafe destination ${target}`, rejected);
  }

  check('blocks IPv4 loopback', isBlockedIpAddress('127.0.0.1'));
  check('blocks IPv4 private range', isBlockedIpAddress('10.20.30.40'));
  check('blocks IPv4 link-local metadata range', isBlockedIpAddress('169.254.169.254'));
  check('blocks IPv4 deprecated transition range', isBlockedIpAddress('192.88.99.1'));
  check('blocks IPv4-mapped IPv6 loopback', isBlockedIpAddress('::ffff:127.0.0.1'));
  check('blocks IPv6 6to4 transition range', isBlockedIpAddress('2002::1'));
  check('blocks IPv6 unique-local range', isBlockedIpAddress('fd00::1'));
  check('allows public IPv4 address', !isBlockedIpAddress('8.8.8.8'));
  check('allows public IPv6 address', !isBlockedIpAddress('2606:4700:4700::1111'));

  // ---- /api/check ----
  console.log('api/check');
  {
    const res = await checkRoute(jsonReq({ url: 'http://127.0.0.1/secret' }));
    check('loopback blocked -> 400', res.status === 400, `got ${res.status}`);
  }
  {
    const res = await checkRoute(jsonReq({}));
    check('missing url -> 400', res.status === 400, `got ${res.status}`);
  }

  // ---- /api/docs ----
  console.log('api/docs');
  {
    const fd = new FormData();
    fd.append('file', new Blob([AI_TEXT + '\n\n' + AI_TEXT], { type: 'text/plain' }), 'essay.txt');
    const res = await docs(new NextRequest('http://localhost/api/docs', { method: 'POST', body: fd }));
    const { ok, body } = await shapeIsStandard(res);
    check('txt upload standard shape', ok && res.status === 200);
    const data = body.data as { filename: string; engines: unknown[] };
    check('txt upload returns filename + engines', data.filename === 'essay.txt' && data.engines.length === 8);
  }
  {
    const fd = new FormData();
    fd.append('file', new Blob(['tiny'], { type: 'text/plain' }), 'a.txt');
    const res = await docs(new NextRequest('http://localhost/api/docs', { method: 'POST', body: fd }));
    check('too-little text -> 400', res.status === 400, `got ${res.status}`);
  }
  {
    const res = await docs(new NextRequest('http://localhost/api/docs', { method: 'POST', body: new FormData() }));
    check('no file -> 400', res.status === 400, `got ${res.status}`);
  }
  {
    const fd = new FormData();
    fd.append('file', new Blob([new Uint8Array(8 * 1024 * 1024 + 128 * 1024)], { type: 'text/plain' }), 'oversized.txt');
    const res = await docs(new NextRequest('http://localhost/api/docs', { method: 'POST', body: fd }));
    check('oversized multipart body rejected before form parsing', res.status === 413, `got ${res.status}`);
  }

  // Real PDF + DOCX fixtures are embedded for repeatable local and CI runs.
  for (const [label, filename, mime, encoded] of [
    ['pdf', 'sample.pdf', 'application/pdf', DOCUMENT_FIXTURES.pdf],
    ['docx', 'sample.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', DOCUMENT_FIXTURES.docx],
  ] as const) {
    const fd = new FormData();
    fd.append('file', new Blob([Buffer.from(encoded, 'base64')], { type: mime }), filename);
    const res = await docs(new NextRequest('http://localhost/api/docs', { method: 'POST', body: fd }));
    const { ok, body } = await shapeIsStandard(res);
    const data = body.data as { score: number; wordCount: number; engines: unknown[] };
    check(`${label} upload extracts + scores`, ok && res.status === 200 && data.wordCount > 20 && data.engines.length === 8, `got ${res.status}`);
  }

  {
    const originalFetch = globalThis.fetch;
    const originalKey = process.env.AI_GATEWAY_API_KEY;
    const originalModel = process.env.AI_GATEWAY_MODEL;
    const originalFallback = process.env.AI_GATEWAY_FALLBACK_MODEL;
    process.env.AI_GATEWAY_API_KEY = 'test-gateway-key';
    process.env.AI_GATEWAY_MODEL = 'alibaba/qwen3.7-flash';
    process.env.AI_GATEWAY_FALLBACK_MODEL = 'openai/gpt-5-nano';
    let receivedPdf = false;
    globalThis.fetch = (async (_input, init) => {
      const body = JSON.parse(String(init?.body)) as { messages: Array<{ content: Array<{ type: string; file?: { filename?: string; file_data?: string } }> }> };
      const filePart = body.messages[1]?.content.find((part) => part.type === 'file');
      receivedPdf = Boolean(filePart?.file?.filename?.endsWith('.pdf') && filePart.file.file_data?.startsWith('data:application/pdf;base64,'));
      return new Response(JSON.stringify({ choices: [{ message: { content: 'The scanned document is legible and generally clear, but several claims are broad and lack concrete supporting detail. Replace generic phrases with specific evidence.' } }] }), {
        status: 200, headers: { 'content-type': 'application/json' },
      });
    }) as typeof fetch;
    try {
      const blankPdf = Buffer.from(DOCUMENT_FIXTURES.pdf, 'base64').toString('latin1')
        .replace(/\(([^()]*)\)/g, (_match, value: string) => '(' + ' '.repeat(value.length) + ')');
      const fd = new FormData();
      fd.append('file', new Blob([Buffer.from(blankPdf, 'latin1')], { type: 'application/pdf' }), 'scanned.pdf');
      const res = await docs(new NextRequest('http://localhost/api/docs', { method: 'POST', body: fd }));
      const { ok, body } = await shapeIsStandard(res);
      const data = body.data as { extractionMode?: string; aiAnalysisStatus?: string; engines?: unknown[] };
      check('scanned PDF falls back to Gateway PDF vision input', ok && receivedPdf && data.extractionMode === 'vision' && data.aiAnalysisStatus === 'available' && Array.isArray(data.engines) && data.engines.length === 0);
    } finally {
      globalThis.fetch = originalFetch;
      if (originalKey === undefined) delete process.env.AI_GATEWAY_API_KEY; else process.env.AI_GATEWAY_API_KEY = originalKey;
      if (originalModel === undefined) delete process.env.AI_GATEWAY_MODEL; else process.env.AI_GATEWAY_MODEL = originalModel;
      if (originalFallback === undefined) delete process.env.AI_GATEWAY_FALLBACK_MODEL; else process.env.AI_GATEWAY_FALLBACK_MODEL = originalFallback;
    }
  }

  // ---- /api/roast ----
  console.log('api/image');
  {
    const originalFetch = globalThis.fetch;
    const originalKey = process.env.AI_GATEWAY_API_KEY;
    const originalModel = process.env.AI_GATEWAY_MODEL;
    const originalFallback = process.env.AI_GATEWAY_FALLBACK_MODEL;
    process.env.AI_GATEWAY_API_KEY = 'test-gateway-key';
    process.env.AI_GATEWAY_MODEL = 'alibaba/qwen3.7-flash';
    process.env.AI_GATEWAY_FALLBACK_MODEL = 'openai/gpt-5-nano';
    let receivedImage = false;
    globalThis.fetch = (async (_input, init) => {
      const body = JSON.parse(String(init?.body)) as { model: string; messages: Array<{ content: Array<{ type: string; image_url?: { url?: string } }> }> };
      const imagePart = body.messages[1]?.content.find((part) => part.type === 'image_url');
      receivedImage = Boolean(imagePart?.image_url?.url?.startsWith('data:image/png;base64,'));
      return new Response(JSON.stringify({ choices: [{ message: { content: 'The screenshot has a clear hierarchy but the primary action lacks sufficient contrast. Improve the button contrast and spacing.' } }] }), {
        status: 200, headers: { 'content-type': 'application/json' },
      });
    }) as typeof fetch;
    try {
      const form = new FormData();
      form.append('file', new Blob([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])], { type: 'image/png' }), 'sample.png');
      const res = await image(new NextRequest('http://localhost/api/image', { method: 'POST', body: form }));
      const { ok, body } = await shapeIsStandard(res);
      const data = body.data as { aiAnalysis?: string; aiAnalysisStatus?: string };
      await check('image review uses a Vercel Gateway vision request', ok && receivedImage && data.aiAnalysisStatus === 'available' && Boolean(data.aiAnalysis));
    } finally {
      globalThis.fetch = originalFetch;
      if (originalKey === undefined) delete process.env.AI_GATEWAY_API_KEY; else process.env.AI_GATEWAY_API_KEY = originalKey;
      if (originalModel === undefined) delete process.env.AI_GATEWAY_MODEL; else process.env.AI_GATEWAY_MODEL = originalModel;
      if (originalFallback === undefined) delete process.env.AI_GATEWAY_FALLBACK_MODEL; else process.env.AI_GATEWAY_FALLBACK_MODEL = originalFallback;
    }
  }

  console.log('api/roast');
  {
    const res = await roast(jsonReq({ host: 'example.com', score: 72, findings: [{ title: 'gradient fog', roast: 'neon everywhere' }] }));
    const { ok, body } = await shapeIsStandard(res);
    // Without an API key it returns { ok, data: { opinion: null, disabled: true } }.
    check('roast standard shape', ok && res.status === 200);
    const data = body.data as { opinion: string | null; disabled: boolean };
    check('roast data has opinion+disabled', 'opinion' in data && 'disabled' in data);
  }

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
}

void main();
