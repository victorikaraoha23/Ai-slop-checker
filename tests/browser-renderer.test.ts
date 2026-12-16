import assert from 'node:assert/strict';
import test from 'node:test';
import { browserRequestAllowed, hostResolverRules, validateRenderInput } from '../browser-renderer/src/security';
import { launchBrowserWithCancellation } from '../browser-renderer/src/lifecycle';

const validInput = {
  sessionId: '11111111-1111-4111-8111-111111111111',
  url: 'https://example.com/',
  host: 'example.com',
  pinnedAddress: '93.184.216.34',
  robotsTxt: 'User-agent: *\nAllow: /\nDisallow: /private',
  timeoutMs: 2_500,
};

test('renderer accepts only a public, same-host standard-port target', () => {
  const parsed = validateRenderInput(validInput);
  assert.equal(parsed.host, 'example.com');
  assert.equal(parsed.pinnedAddress, '93.184.216.34');
  assert.equal(parsed.timeoutMs, 2_500);
});

test('renderer rejects private, loopback, mismatched, and non-standard targets', () => {
  assert.throws(() => validateRenderInput({ ...validInput, pinnedAddress: '127.0.0.1' }));
  assert.throws(() => validateRenderInput({ ...validInput, pinnedAddress: '169.254.169.254' }));
  assert.throws(() => validateRenderInput({ ...validInput, pinnedAddress: '::ffff:127.0.0.1' }));
  assert.throws(() => validateRenderInput({ ...validInput, pinnedAddress: 'fc00::1' }));
  assert.throws(() => validateRenderInput({ ...validInput, url: 'https://other.example/' }));
  assert.throws(() => validateRenderInput({ ...validInput, url: 'https://example.com:8443/' }));
  assert.throws(() => validateRenderInput({ ...validInput, url: 'https://user:pass@example.com/' }));
  assert.throws(() => validateRenderInput({ ...validInput, host: 'localhost', url: 'https://localhost/', pinnedAddress: '93.184.216.34' }));
  assert.throws(() => validateRenderInput({ ...validInput, host: 'printer.local', url: 'https://printer.local/' }));
  assert.throws(() => validateRenderInput({ ...validInput, host: 'metadata.internal', url: 'https://metadata.internal/' }));
});


test('renderer rejects malformed URLs, unsafe schemes, credentials, and host confusion', () => {
  for (const url of [
    'file:///etc/passwd',
    'ftp://example.com/resource',
    'http://example.com:8080/',
    'https://user@example.com/',
    'https://example.com@127.0.0.1/',
    'https://127.0.0.1/',
    'https://[::1]/',
    'https://169.254.169.254/latest/meta-data/',
  ]) {
    assert.throws(() => validateRenderInput({ ...validInput, url }));
  }
  assert.throws(() => validateRenderInput({ ...validInput, url: 'not a URL' }));
  assert.throws(() => validateRenderInput({ ...validInput, host: 'example.com.' }));
});

test('browser requests are constrained by host, method, port, and robots rules', () => {
  assert.equal(browserRequestAllowed('https://example.com/app.js', 'GET', 'example.com', validInput.robotsTxt), true);
  assert.equal(browserRequestAllowed('https://example.com/private/data', 'GET', 'example.com', validInput.robotsTxt), false);
  assert.equal(browserRequestAllowed('https://cdn.example.net/app.js', 'GET', 'example.com', validInput.robotsTxt), false);
  assert.equal(browserRequestAllowed('http://127.0.0.1/admin', 'GET', 'example.com', validInput.robotsTxt), false);
  assert.equal(browserRequestAllowed('https://example.com/api/write', 'POST', 'example.com', validInput.robotsTxt), false);
  assert.equal(browserRequestAllowed('https://example.com:8443/app.js', 'GET', 'example.com', validInput.robotsTxt), false);
  assert.equal(browserRequestAllowed('https://example.com@127.0.0.1/admin', 'GET', 'example.com', validInput.robotsTxt), false);
  assert.equal(browserRequestAllowed('https://93.184.216.34/app.js', 'GET', 'example.com', validInput.robotsTxt), false);
  assert.equal(browserRequestAllowed('ftp://example.com/app.js', 'GET', 'example.com', validInput.robotsTxt), false);
  assert.equal(browserRequestAllowed('https://example.com/app.js', 'PUT', 'example.com', validInput.robotsTxt), false);
  assert.equal(browserRequestAllowed('https://example.com/private/data', 'HEAD', 'example.com', validInput.robotsTxt), false);
});

test('browser DNS rules pin the requested hostname and fail closed for other names', () => {
  assert.equal(
    hostResolverRules('example.com', '93.184.216.34'),
    'MAP example.com 93.184.216.34, MAP * ~NOTFOUND',
  );
  assert.equal(hostResolverRules('93.184.216.34', '93.184.216.34'), 'MAP * ~NOTFOUND');
  assert.equal(
    hostResolverRules('2001:4860:4860::8888', '2001:4860:4860::8888'),
    'MAP * ~NOTFOUND',
  );
});


test('a browser that finishes launching after cancellation is closed before ownership is released', async () => {
  const controller = new AbortController();
  let finishLaunch: ((browser: { close: () => Promise<void> }) => void) | undefined;
  let closed = false;
  const pending = launchBrowserWithCancellation(
    () => new Promise<{ close: () => Promise<void> }>((resolve) => { finishLaunch = resolve; }),
    controller.signal,
  );
  controller.abort();
  finishLaunch?.({ close: async () => { closed = true; } });
  await assert.rejects(pending, /cancelled/i);
  assert.equal(closed, true);
});


test('an already-cancelled request does not start Chromium', async () => {
  const controller = new AbortController();
  controller.abort();
  let launched = false;
  await assert.rejects(
    launchBrowserWithCancellation(async () => {
      launched = true;
      return { close: async () => undefined };
    }, controller.signal),
    /cancelled/i,
  );
  assert.equal(launched, false);
});
