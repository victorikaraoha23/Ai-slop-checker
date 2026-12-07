import type { NextRequest } from 'next/server';

/** Stable, user-safe error for invalid or unreadable API request bodies. */
export class ApiRequestError extends Error {
  constructor(message: string, readonly status: number, readonly code: string) {
    super(message);
    this.name = 'ApiRequestError';
  }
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
