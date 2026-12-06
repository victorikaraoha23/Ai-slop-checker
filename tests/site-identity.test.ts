import assert from 'node:assert/strict';
import test from 'node:test';
import { isScanId, siteHostLabel } from '../lib/site/identity';

test('site host labels remove only the leading www prefix', () => {
  assert.equal(siteHostLabel('www.example.com'), 'example.com');
  assert.equal(siteHostLabel('example.com'), 'example.com');
  assert.equal(siteHostLabel('www.example.co.uk'), 'example.co.uk');
  assert.equal(siteHostLabel('www2.example.com'), 'www2.example.com');
  assert.equal(siteHostLabel('[2606:4700:4700::1111]'), '[2606:4700:4700::1111]');
});

test('scan identifiers accept UUIDs and reject malformed or non-string values', () => {
  assert.equal(isScanId('550e8400-e29b-41d4-a716-446655440000'), true);
  assert.equal(isScanId('550E8400-E29B-41D4-A716-446655440000'), true);
  assert.equal(isScanId('550e8400-e29b-01d4-a716-446655440000'), false);
  assert.equal(isScanId('550e8400-e29b-41d4-7716-446655440000'), false);
  assert.equal(isScanId('not-a-uuid'), false);
  assert.equal(isScanId(null), false);
  assert.equal(isScanId(123), false);
});
