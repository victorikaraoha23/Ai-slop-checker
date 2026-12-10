import assert from 'node:assert/strict';
import test from 'node:test';
import { allowedByRobots } from '../lib/site/robots-policy';

test('robots parser supports wildcard paths, grouped agents, specific groups and Allow tie-breaks', () => {
  assert.equal(allowedByRobots('User-agent: *\nDisallow: /*', '/private'), false);
  assert.equal(allowedByRobots('User-agent: slopcheck\nUser-agent: otherbot\nDisallow: /private', '/private/a'), false);
  assert.equal(allowedByRobots('User-agent: *\nDisallow: /\nUser-agent: slopcheck\nAllow: /public', '/public'), true);
  assert.equal(allowedByRobots('User-agent: *\nDisallow: /same\nAllow: /same', '/same'), true);
  assert.equal(allowedByRobots('User-agent: *\nDisallow: /private$', '/private'), false);
  assert.equal(allowedByRobots('User-agent: *\nDisallow: /private$', '/private/child'), true);
});

test('robots wildcard matching stays bounded for adversarial patterns', () => {
  const hostileRule = 'User-agent: *\nDisallow: /' + 'a*'.repeat(80) + 'b';
  const longPath = '/' + 'a'.repeat(8000);
  const started = Date.now();
  assert.equal(allowedByRobots(hostileRule, longPath), true);
  assert.ok(Date.now() - started < 250, 'wildcard matching should not catastrophically backtrack');
});

test('robots parser ignores malformed lines and caps oversized rules', () => {
  assert.equal(allowedByRobots('not-a-directive\nUser-agent: *\nDisallow: /private', '/public'), true);
  assert.equal(allowedByRobots('User-agent: *\nDisallow: /' + 'x'.repeat(2049), '/private'), true);
});
