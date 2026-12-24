import assert from 'node:assert/strict';
import test from 'node:test';
import { generateAiAnalysis } from '../lib/site/ai-analysis';

const originalFetch = globalThis.fetch;
const originalKey = process.env.AI_GATEWAY_API_KEY;
const originalModel = process.env.AI_GATEWAY_MODEL;
const originalFallback = process.env.AI_GATEWAY_FALLBACK_MODEL;
const originalOidc = process.env.VERCEL_OIDC_TOKEN;

async function withEnv(run: () => Promise<void>) {
  try {
    await run();
  } finally {
    globalThis.fetch = originalFetch;
    if (originalKey === undefined) delete process.env.AI_GATEWAY_API_KEY;
    else process.env.AI_GATEWAY_API_KEY = originalKey;
    if (originalModel === undefined) delete process.env.AI_GATEWAY_MODEL;
    else process.env.AI_GATEWAY_MODEL = originalModel;
    if (originalFallback === undefined) delete process.env.AI_GATEWAY_FALLBACK_MODEL;
    else process.env.AI_GATEWAY_FALLBACK_MODEL = originalFallback;
    if (originalOidc === undefined) delete process.env.VERCEL_OIDC_TOKEN;
    else process.env.VERCEL_OIDC_TOKEN = originalOidc;
  }
}

test('AI analysis reports when the provider is not configured', async () => {
  delete process.env.AI_GATEWAY_API_KEY;
  delete process.env.VERCEL_OIDC_TOKEN;
  let called = false;
  globalThis.fetch = (async () => { called = true; throw new Error('unexpected fetch'); }) as typeof fetch;
  await withEnv(async () => {
    const result = await generateAiAnalysis('example.com', 20, [], [], null, '1 of 1 pages scanned.', 'Example page copy');
    assert.deepEqual(result, { status: 'not_configured', content: null });
    assert.equal(called, false);
  });
});

test('AI analysis sends bounded page evidence and accepts useful provider output', async () => {
  process.env.AI_GATEWAY_API_KEY = 'test-gateway-key';
  process.env.AI_GATEWAY_MODEL = 'test/provider-model';
  let authorization = '';
  let requestBody: Record<string, unknown> = {};
  globalThis.fetch = (async (_input, init) => {
    authorization = new Headers(init?.headers).get('authorization') ?? '';
    requestBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
    return new Response(JSON.stringify({
      choices: [{ message: { content: 'The homepage explains its core offer clearly. The pricing page is missing useful plan details. Add a comparison of the available plans.' } }],
    }), { status: 200, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
  await withEnv(async () => {
    const result = await generateAiAnalysis('example.com', 20, [], [], null, '1 of 1 pages scanned.', 'Homepage copy: Example service');
    assert.equal(authorization, 'Bearer test-gateway-key');
    assert.equal(requestBody.model, 'test/provider-model');
    const messages = requestBody.messages as Array<{ content: string }>;
    assert.match(messages[1]?.content ?? '', /Homepage copy: Example service/);
    assert.equal(result.status, 'available');
    assert.match(result.content ?? '', /pricing page/);
  });
});

test('AI analysis identifies provider failures without failing the scan', async () => {
  process.env.AI_GATEWAY_API_KEY = 'test-gateway-key';
  globalThis.fetch = (async () => new Response('unavailable', { status: 503 })) as typeof fetch;
  await withEnv(async () => {
    const result = await generateAiAnalysis('example.com', 20, [], [], null, '1 of 1 pages scanned.', '');
    assert.deepEqual(result, { status: 'provider_error', content: null });
  });
});

test('AI analysis identifies timeouts', async () => {
  process.env.AI_GATEWAY_API_KEY = 'test-gateway-key';
  globalThis.fetch = (async () => { throw new DOMException('Timed out', 'TimeoutError'); }) as typeof fetch;
  await withEnv(async () => {
    const result = await generateAiAnalysis('example.com', 20, [], [], null, '1 of 1 pages scanned.', '');
    assert.deepEqual(result, { status: 'timed_out', content: null });
  });
});

test('AI analysis identifies a timeout while reading the provider response body', async () => {
  process.env.AI_GATEWAY_API_KEY = 'test-gateway-key';
  globalThis.fetch = (async () => new Response(new ReadableStream<Uint8Array>({
    start(controller) {
      controller.error(new DOMException('The operation was aborted', 'AbortError'));
    },
  }), { status: 200, headers: { 'content-type': 'application/json' } })) as typeof fetch;
  await withEnv(async () => {
    const result = await generateAiAnalysis('example.com', 20, [], [], null, '1 of 1 pages scanned.', '');
    assert.deepEqual(result, { status: 'timed_out', content: null });
  });
});

test('AI analysis rejects empty or malformed provider output', async () => {
  process.env.AI_GATEWAY_API_KEY = 'test-gateway-key';
  globalThis.fetch = (async () => new Response(JSON.stringify({
    choices: [{ message: { content: '   ' } }],
  }), { status: 200, headers: { 'content-type': 'application/json' } })) as typeof fetch;
  await withEnv(async () => {
    const result = await generateAiAnalysis('example.com', 20, [], [], null, '1 of 1 pages scanned.', '');
    assert.deepEqual(result, { status: 'invalid_response', content: null });
  });
});
