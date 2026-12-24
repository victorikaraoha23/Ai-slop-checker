import assert from 'node:assert/strict';
import test from 'node:test';
import { generateGatewayText } from '../lib/ai-gateway';

const originalFetch = globalThis.fetch;
const keys = ['AI_GATEWAY_API_KEY', 'VERCEL_OIDC_TOKEN', 'AI_GATEWAY_MODEL', 'AI_GATEWAY_FALLBACK_MODEL'] as const;
const original = Object.fromEntries(keys.map((key) => [key, process.env[key]]));

async function withEnv(run: () => Promise<void>) {
  try { await run(); }
  finally {
    globalThis.fetch = originalFetch;
    for (const key of keys) {
      const value = original[key];
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

test('Gateway reports missing credentials without making a request', async () => {
  delete process.env.AI_GATEWAY_API_KEY;
  delete process.env.VERCEL_OIDC_TOKEN;
  let calls = 0;
  globalThis.fetch = (async () => { calls++; throw new Error('unexpected request'); }) as typeof fetch;
  await withEnv(async () => {
    const result = await generateGatewayText([{ role: 'user', content: 'hello' }]);
    assert.equal(result.status, 'not_configured');
    assert.equal(calls, 0);
  });
});

test('Gateway accepts Vercel OIDC authentication', async () => {
  delete process.env.AI_GATEWAY_API_KEY;
  process.env.VERCEL_OIDC_TOKEN = 'test-oidc-token';
  process.env.AI_GATEWAY_MODEL = 'openai/gpt-5-nano';
  process.env.AI_GATEWAY_FALLBACK_MODEL = 'openai/gpt-5-nano';
  let authorization = '';
  globalThis.fetch = (async (_input, init) => {
    authorization = new Headers(init?.headers).get('authorization') ?? '';
    return new Response(JSON.stringify({ choices: [{ message: { content: 'A useful and sufficiently detailed AI response.' } }] }), {
      status: 200, headers: { 'content-type': 'application/json' },
    });
  }) as typeof fetch;
  await withEnv(async () => {
    const result = await generateGatewayText([{ role: 'user', content: 'hello' }]);
    assert.equal(authorization, 'Bearer test-oidc-token');
    assert.equal(result.status, 'available');
  });
});

test('Gateway retries a transient provider failure with the configured fallback model', async () => {
  process.env.AI_GATEWAY_API_KEY = 'test-key';
  process.env.AI_GATEWAY_MODEL = 'alibaba/qwen3.7-flash';
  process.env.AI_GATEWAY_FALLBACK_MODEL = 'openai/gpt-5-nano';
  const models: string[] = [];
  globalThis.fetch = (async (_input, init) => {
    const body = JSON.parse(String(init?.body)) as { model: string; max_tokens?: number; temperature?: number; providerOptions?: { gateway?: { disallowPromptTraining?: boolean } } };
    models.push(body.model);
    assert.equal(body.providerOptions?.gateway?.disallowPromptTraining, true);
    assert.equal(body.max_tokens, 420);
    assert.equal('temperature' in body, false);
    if (models.length === 1) return new Response('busy', { status: 503 });
    return new Response(JSON.stringify({ choices: [{ message: { content: 'Fallback returned a useful response for this request.' } }] }), {
      status: 200, headers: { 'content-type': 'application/json' },
    });
  }) as typeof fetch;
  await withEnv(async () => {
    const result = await generateGatewayText([{ role: 'user', content: 'hello' }]);
    assert.deepEqual(models, ['alibaba/qwen3.7-flash', 'openai/gpt-5-nano']);
    assert.equal(result.status, 'available');
    assert.equal(result.model, 'openai/gpt-5-nano');
  });
});

test('Gateway does not spend a fallback attempt after authentication or credit errors', async () => {
  process.env.AI_GATEWAY_API_KEY = 'test-key';
  process.env.AI_GATEWAY_MODEL = 'alibaba/qwen3.7-flash';
  process.env.AI_GATEWAY_FALLBACK_MODEL = 'openai/gpt-5-nano';
  let calls = 0;
  globalThis.fetch = (async () => { calls++; return new Response('unauthorized', { status: 401 }); }) as typeof fetch;
  await withEnv(async () => {
    const result = await generateGatewayText([{ role: 'user', content: 'hello' }]);
    assert.equal(result.status, 'provider_error');
    assert.equal(calls, 1);
  });
});
