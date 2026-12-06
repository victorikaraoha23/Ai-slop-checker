import assert from 'node:assert/strict';
import test from 'node:test';
import { generateAiAnalysis } from '../lib/site/ai-analysis';

const originalFetch = globalThis.fetch;
const originalKey = process.env.OPENROUTER_API_KEY;
const originalModel = process.env.OPENROUTER_MODEL;

test('optional AI narrative is skipped when OpenRouter is not configured', async () => {
  delete process.env.OPENROUTER_API_KEY;
  let called = false;
  globalThis.fetch = (async () => {
    called = true;
    throw new Error('fetch should not be called');
  }) as typeof fetch;
  try {
    assert.equal(await generateAiAnalysis('example.com', 20, [], null, '1 of 1 pages scanned.'), null);
    assert.equal(called, false);
  } finally {
    globalThis.fetch = originalFetch;
    if (originalKey === undefined) delete process.env.OPENROUTER_API_KEY;
    else process.env.OPENROUTER_API_KEY = originalKey;
    if (originalModel === undefined) delete process.env.OPENROUTER_MODEL;
    else process.env.OPENROUTER_MODEL = originalModel;
  }
});

test('AI narrative uses bounded provider output and configured credentials', async () => {
  process.env.OPENROUTER_API_KEY = 'test-openrouter-key';
  process.env.OPENROUTER_MODEL = 'test/provider-model';
  let authorization = '';
  const requestBodies: Record<string, unknown>[] = [];
  globalThis.fetch = (async (_input, init) => {
    authorization = new Headers(init?.headers).get('authorization') ?? '';
    requestBodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
    return new Response(JSON.stringify({
      choices: [{ message: { content: '  ' + 'A'.repeat(2_000) + '  ' } }],
    }), { status: 200, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
  try {
    const output = await generateAiAnalysis('example.com', 20, [], null, '1 of 1 pages scanned.');
    assert.equal(authorization, 'Bearer test-openrouter-key');
    assert.equal(requestBodies[0]?.model, 'test/provider-model');
    assert.equal(output?.length, 1_800);
  } finally {
    globalThis.fetch = originalFetch;
    if (originalKey === undefined) delete process.env.OPENROUTER_API_KEY;
    else process.env.OPENROUTER_API_KEY = originalKey;
    if (originalModel === undefined) delete process.env.OPENROUTER_MODEL;
    else process.env.OPENROUTER_MODEL = originalModel;
  }
});

test('AI narrative gracefully falls back when the provider fails', async () => {
  process.env.OPENROUTER_API_KEY = 'test-openrouter-key';
  globalThis.fetch = (async () => new Response('unavailable', { status: 503 })) as typeof fetch;
  try {
    assert.equal(await generateAiAnalysis('example.com', 20, [], null, '1 of 1 pages scanned.'), null);
  } finally {
    globalThis.fetch = originalFetch;
    if (originalKey === undefined) delete process.env.OPENROUTER_API_KEY;
    else process.env.OPENROUTER_API_KEY = originalKey;
    if (originalModel === undefined) delete process.env.OPENROUTER_MODEL;
    else process.env.OPENROUTER_MODEL = originalModel;
  }
});
