import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';
import { ApiRequestError } from './api-payload';

/* ------------------------------------------------------------------ *
 * Shared API response and input helpers. Request-body parsing lives in
 * api-payload.ts; distributed rate limiting lives in rate-limit.ts.
 * ------------------------------------------------------------------ */

export interface ApiOk<T> {
  ok: true;
  data: T;
}
export interface ApiErr {
  ok: false;
  error: string;
  code?: string;
}

export function apiErrorResponse(error: unknown, fallback = 'The request could not be completed. Please try again.'): NextResponse<ApiErr> {
  if (error instanceof ApiRequestError) return jsonErr(error.message, error.status, error.code);
  return jsonErr(fallback, 500, 'INTERNAL_ERROR');
}

/** Success envelope. `no-store` so nothing is cached at the edge. */
export function jsonOk<T>(data: T, status = 200): NextResponse<ApiOk<T>> {
  return NextResponse.json({ ok: true, data }, {
    status,
    headers: { 'Cache-Control': 'no-store' },
  });
}

/** Error envelope. Message is user-safe (never a stack trace). */
export function jsonErr(message: string, status = 400, code?: string): NextResponse<ApiErr> {
  return NextResponse.json({ ok: false, error: message, ...(code ? { code } : {}) }, {
    status,
    headers: { 'Cache-Control': 'no-store' },
  });
}

export function asString(v: unknown, max = 4096): string {
  return typeof v === 'string' ? v.slice(0, max) : '';
}

/** Normalize a user URL and reject non-http(s) + private/internal hosts. */
export function normalizeUrl(input: string): string {
  let v = input.trim();
  if (!v) throw new Error('Enter a URL first.');
  if (!/^https?:\\/\\//i.test(v)) v = 'https://' + v;
  const u = new URL(v);
  if (!['http:', 'https:'].includes(u.protocol)) {
    throw new Error('Only http(s) URLs are supported.');
  }
  if (isPrivateHost(u.hostname)) {
    throw new Error('Private network addresses are blocked.');
  }
  return u.toString();
}

const PRIVATE =
  /^(localhost|127\\.|10\\.|192\\.168\\.|172\\.(1[6-9]|2\\d|3[01])\\.|0\\.0\\.0\\.0|169\\.254\\.|::1$|\\[::1\\]$|fe80:|fd|fc)/i;

export function isPrivateHost(hostname: string): boolean {
  const h = hostname.replace(/^\\[|\\]$/g, '').toLowerCase();
  return PRIVATE.test(h);
}

/** Best-effort client IP. Prefer the platform-set single-IP header over a client-supplied XFF chain. */
export function clientIp(req: NextRequest): string {
  const real = req.headers.get('x-real-ip');
  if (real) return real.trim();
  const xff = req.headers.get('x-forwarded-for');
  if (xff) return xff.split(',').at(-1)?.trim() || 'local';
  return 'local';
}

// Compatibility facade: routes and existing consumers keep their established imports.
export { ApiRequestError, readBoundedJsonResponse, readJson, readJsonStrict } from './api-payload';
export { rateLimit } from './rate-limit';
export type { RateLimitResult } from './rate-limit';
