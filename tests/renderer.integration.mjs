import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';

const baseUrl = process.env.BROWSER_RENDERER_TEST_URL ?? 'http://127.0.0.1:8787';
const token = process.env.BROWSER_RENDERER_TOKEN ?? '';
const host = 'raw.githubusercontent.com';

if (token.length < 32) {
  throw new Error('BROWSER_RENDERER_TOKEN must contain at least 32 characters.');
}

async function waitForHealth() {
  const deadline = Date.now() + 45_000;
  let lastError;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(new URL('/health', baseUrl), {
        signal: AbortSignal.timeout(1_500),
      });
      if (response.ok) return;
      lastError = new Error(`Renderer health returned HTTP ${response.status}`);
    } catch (error) {
      lastError = error;
    }
    await new Promise((resolve) => setTimeout(resolve, 1_000));
  }
  throw lastError ?? new Error('Renderer did not become healthy within 45 seconds.');
}

await waitForHealth();

const health = await fetch(new URL('/health', baseUrl));
assert.equal(health.status, 200);
assert.deepEqual(await health.json(), { ok: true });

const unauthorized = await fetch(new URL('/render', baseUrl), {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({}),
});
assert.equal(unauthorized.status, 401, 'render endpoint must require bearer authentication');

const resolved = await lookup(host, { family: 4 });
assert.equal(isIP(resolved.address), 4, 'integration fixture must resolve to IPv4');

const sessionId = randomUUID();
const rendered = await fetch(new URL('/render', baseUrl), {
  method: 'POST',
  headers: {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
    Accept: 'application/json',
  },
  body: JSON.stringify({
    sessionId,
    url: `https://${host}/victorikaraoha23/Ai-slop-checker/main/.editorconfig`,
    host,
    pinnedAddress: resolved.address,
    robotsTxt: 'User-agent: *\nAllow: /',
    timeoutMs: 3_000,
  }),
  signal: AbortSignal.timeout(12_000),
});

const payload = await rendered.json();
assert.equal(rendered.status, 200, `Chromium render failed: ${payload.error ?? rendered.status}`);
assert.equal(payload.ok, true);
assert.equal(new URL(payload.finalUrl).hostname, host);
assert.equal(typeof payload.html, 'string');
assert.match(payload.html, /<html[\s>]/i);
assert.match(payload.html, /root = true/i);
assert.ok(Buffer.byteLength(payload.html, 'utf8') <= 600_000);

const closed = await fetch(new URL('/close', baseUrl), {
  method: 'POST',
  headers: {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  },
  body: JSON.stringify({ sessionId }),
});
assert.equal(closed.status, 200);
assert.equal((await closed.json()).ok, true);

process.stdout.write('Renderer container integration passed: health, auth, pinned-IP Chromium render, bounded HTML, and session cleanup.\n');
