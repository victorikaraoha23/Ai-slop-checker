import { isIP } from 'node:net';
import { isBlockedIpAddress } from '../../lib/safe-fetch';
import { isAllowedBrowserRequest } from '../../lib/site/robots';

export interface RenderInput {
  sessionId: string;
  url: string;
  host: string;
  pinnedAddress: string;
  robotsTxt: string;
  timeoutMs: number;
}

function isUnsafeHostname(host: string): boolean {
  if (isIP(host) !== 0) return false;
  const normalized = host.toLowerCase().replace(/\.$/, '');
  return !normalized.includes('.') ||
    normalized === 'localhost' ||
    ['.localhost', '.local', '.internal', '.home.arpa', '.onion', '.test', '.invalid'].some(suffix => normalized.endsWith(suffix));
}

export function validateRenderInput(value: unknown): RenderInput {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('Invalid render request.');
  }
  const input = value as Record<string, unknown>;
  if (
    typeof input.sessionId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(input.sessionId) ||
    typeof input.url !== 'string' || input.url.length > 2048 ||
    typeof input.host !== 'string' || input.host.length > 253 ||
    typeof input.pinnedAddress !== 'string' || input.pinnedAddress.length > 64 ||
    typeof input.robotsTxt !== 'string' || Buffer.byteLength(input.robotsTxt, 'utf8') > 256_000
  ) {
    throw new Error('Invalid render request fields.');
  }

  const url = new URL(input.url);
  const host = input.host.toLowerCase().replace(/^\[|\]$/g, '');
  const parsedHost = url.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  const pinnedAddress = input.pinnedAddress.replace(/^\[|\]$/g, '');
  const family = isIP(pinnedAddress);
  if (
    !['http:', 'https:'].includes(url.protocol) ||
    url.username || url.password ||
    parsedHost !== host ||
    isUnsafeHostname(host) ||
    (url.port && url.port !== (url.protocol === 'https:' ? '443' : '80')) ||
    !family || isBlockedIpAddress(pinnedAddress) ||
    (isIP(host) !== 0 && host !== pinnedAddress)
  ) {
    throw new Error('Render request is outside the permitted public HTTP(S) scope.');
  }

  const timeoutMs = typeof input.timeoutMs === 'number' && Number.isFinite(input.timeoutMs)
    ? Math.max(500, Math.min(3_200, Math.floor(input.timeoutMs)))
    : 2_500;

  return {
    sessionId: input.sessionId,
    url: url.toString(),
    host,
    pinnedAddress,
    robotsTxt: input.robotsTxt,
    timeoutMs,
  };
}

export function browserRequestAllowed(
  url: string,
  method: string,
  host: string,
  robotsTxt: string,
): boolean {
  return isAllowedBrowserRequest(url, method, host, robotsTxt);
}

export function hostResolverRules(host: string, pinnedAddress: string): string {
  const family = isIP(host);
  const fallback = 'MAP * ~NOTFOUND';
  if (family !== 0) return fallback;
  const mapped = isIP(pinnedAddress) === 6 ? '[' + pinnedAddress + ']' : pinnedAddress;
  return 'MAP ' + host + ' ' + mapped + ', ' + fallback;
}
