import assert from 'node:assert/strict';
import test from 'node:test';
import { isBlockedIpAddress } from '../lib/safe-fetch-ip';

test('blocks non-public and special-purpose IPv4 ranges', () => {
  for (const address of [
    '0.0.0.0',
    '10.1.2.3',
    '100.64.0.1',
    '127.0.0.1',
    '169.254.169.254',
    '172.16.0.1',
    '172.31.255.254',
    '192.0.0.1',
    '192.0.2.1',
    '192.88.99.1',
    '192.168.1.1',
    '198.18.0.1',
    '198.19.255.254',
    '198.51.100.1',
    '203.0.113.1',
    '224.0.0.1',
    '255.255.255.255',
  ]) {
    assert.equal(isBlockedIpAddress(address), true, address);
  }
});

test('keeps public IPv4 boundary addresses eligible', () => {
  for (const address of [
    '8.8.8.8',
    '100.63.255.255',
    '100.128.0.0',
    '172.15.255.255',
    '172.32.0.0',
    '192.0.1.1',
    '198.17.255.255',
    '198.20.0.0',
    '203.0.114.1',
  ]) {
    assert.equal(isBlockedIpAddress(address), false, address);
  }
});

test('blocks non-global, transition, and documentation IPv6 ranges', () => {
  for (const address of [
    '::',
    '::1',
    '::ffff:127.0.0.1',
    '::ffff:10.0.0.1',
    'fc00::1',
    'fd00::1',
    'fe80::1',
    '2001:db8::1',
    '2001:0::1',
    '2002::1',
    '3fff::1',
    'ff02::1',
  ]) {
    assert.equal(isBlockedIpAddress(address), true, address);
  }
});

test('allows public IPv6 and public IPv4-mapped IPv6 addresses', () => {
  for (const address of [
    '2606:4700:4700::1111',
    '2001:4860:4860::8888',
    '::ffff:8.8.8.8',
  ]) {
    assert.equal(isBlockedIpAddress(address), false, address);
  }
});

test('rejects malformed addresses and unsupported hostname inputs', () => {
  for (const address of [
    '',
    'example.com',
    '256.1.1.1',
    '1.2.3',
    '2001:::1',
    'gggg::1',
  ]) {
    assert.equal(isBlockedIpAddress(address), true, JSON.stringify(address));
  }
});
