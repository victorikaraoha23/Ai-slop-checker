import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';

/* ------------------------------------------------------------------ *
 * Shared API layer — one response shape for every route, plus the
 * guards (validation, size caps, SSRF) that keep the
 * endpoints standardized, error-proof and safe to expose publicly.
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

export class ApiRequestError extends Error {
  constructor(message: string, readonly status: number, readonly code: string) {
    super(message);
    this.name = 'ApiRequestError';
  }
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

/** Read a stream into memory only while it remains below the supplied byte ceiling. */
async function readBoundedStream(
  stream: ReadableStream<Uint8Array>,
  maxBytes: number,
  onLimitExceeded: () => Error,
): Promise<Uint8Array> {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) {
        await reader.cancel();
        throw onLimitExceeded();
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

/** Parse a bounded JSON body; oversized or malformed input becomes an empty object. */
export async function readJson(req: NextRequest): Promise<Record<string, unknown>> {
  const maxBytes = 256 * 1024;
  const contentLength = Number(req.headers.get('content-length') ?? 0);
  if (contentLength > maxBytes || !req.body) return {};

  try {
    const bytes = await readBoundedStream(req.body, maxBytes, () => new Error('Request body exceeded the size limit.'));
    const value: unknown = JSON.parse(new TextDecoder().decode(bytes));
    return value && typeof value === 'object' && !Array.isArray(value)
      ? value as Record<string, unknown>
      : {};
  } catch {
    return {};
  }
}

/** Parse a bounded JSON request and preserve the reason when input is invalid. */
export async function readJsonStrict(req: NextRequest): Promise<Record<string, unknown>> {
  const maxBytes = 256 * 1024;
  const contentLength = Number(req.headers.get('content-length') ?? 0);
  if (Number.isFinite(contentLength) && contentLength > maxBytes) {
    throw new ApiRequestError('The request is too large. Reduce the input and try again.', 413, 'BODY_TOO_LARGE');
  }
  if (!req.body) throw new ApiRequestError('A JSON request body is required.', 400, 'MISSING_BODY');

  try {
    const bytes = await readBoundedStream(req.body, maxBytes, () =>
      new ApiRequestError('The request is too large. Reduce the input and try again.', 413, 'BODY_TOO_LARGE'));
    let parsed: unknown;
    try { parsed = JSON.parse(new TextDecoder().decode(bytes)); }
    catch { throw new ApiRequestError('The request body must contain valid JSON.', 400, 'INVALID_JSON'); }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new ApiRequestError('The JSON request body must be an object.', 400, 'INVALID_BODY');
    }
    return parsed as Record<string, unknown>;
  } catch (error) {
    if (error instanceof ApiRequestError) throw error;
    throw new ApiRequestError('Could not read the request body. Please try again.', 400, 'UNREADABLE_BODY');
  }
}

/** Read a provider JSON response with a strict byte ceiling. */
export async function readBoundedJsonResponse(response: Response, maxBytes = 64 * 1024): Promise<unknown> {
  const declared = Number(response.headers.get('content-length') ?? 0);
  if (declared > maxBytes) throw new Error('AI provider response exceeded the size limit.');
  if (!response.body) throw new Error('AI provider returned an empty response.');
  const bytes = await readBoundedStream(response.body, maxBytes, () =>
    new Error('AI provider response exceeded the size limit.'));
  return JSON.parse(new TextDecoder().decode(bytes)) as unknown;
}

export function asString(v: unknown, max = 4096): string {
  return typeof v === 'string' ? v.slice(0, max) : '';
}

/** Normalize a user URL and reject non-http(s) + private/internal hosts. */
export function normalizeUrl(input: string): string {
  let v = input.trim();
  if (!v) throw new Error('Enter a URL first.');
  if (!/^https?:\/\//i.test(v)) v = 'https://' + v;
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
  /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|0\.0\.0\.0|169\.254\.|::1$|\[::1\]$|fe80:|fd|fc)/i;

export function isPrivateHost(hostname: string): boolean {
  const h = hostname.replace(/^\[|\]$/g, '').toLowerCase();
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

export { rateLimit } from './rate-limit';
export type { RateLimitResult } from './rate-limit';
