import { createHash } from 'node:crypto';

/* Distributed fixed-window rate limiting via Upstash Redis REST.
 * Local development may use an in-memory fallback. Production fails closed
 * when Redis is missing or unreachable; never silently downgrade to per-instance
 * counters in a serverless deployment. */
export interface RateLimitResult {
  allowed: boolean;
  unavailable: boolean;
}

const localBuckets = new Map<string, number[]>();

function localRateLimit(key: string, limit: number, windowMs: number): boolean {
  const now = Date.now();
  const active = (localBuckets.get(key) ?? []).filter((time) => now - time < windowMs);
  if (active.length >= limit) {
    localBuckets.set(key, active);
    return false;
  }
  active.push(now);
  localBuckets.set(key, active);
  if (localBuckets.size > 5000) {
    for (const [bucket, times] of localBuckets) {
      if (times.every((time) => now - time >= windowMs)) localBuckets.delete(bucket);
    }
  }
  return true;
}

const RATE_LIMIT_SCRIPT = [
  "local current = redis.call('INCR', KEYS[1])",
  "if current == 1 then redis.call('PEXPIRE', KEYS[1], ARGV[1]) end",
  "local ttl = redis.call('PTTL', KEYS[1])",
  "return {current, ttl}",
].join("\n");

export async function rateLimit(
  key: string,
  limit: number,
  windowMs = 60_000,
): Promise<RateLimitResult> {
  const restUrl = process.env.UPSTASH_REDIS_REST_URL;
  const restToken = process.env.UPSTASH_REDIS_REST_TOKEN;

  if (!restUrl || !restToken) {
    if (process.env.NODE_ENV === 'production') return { allowed: false, unavailable: true };
    return { allowed: localRateLimit(key, limit, windowMs), unavailable: false };
  }

  try {
    const endpoint = new URL(restUrl);
    if (endpoint.protocol !== 'https:' && process.env.NODE_ENV === 'production') {
      throw new Error('Redis REST endpoint must use HTTPS.');
    }

    const digest = createHash('sha256').update(key).digest('hex');
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${restToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(['EVAL', RATE_LIMIT_SCRIPT, '1', `slopcheck:rate:${digest}`, String(windowMs)]),
      cache: 'no-store',
      signal: AbortSignal.timeout(2_000),
    });

    const payload = await response.json() as { result?: unknown; error?: string };
    if (!response.ok || payload.error || !Array.isArray(payload.result)) {
      throw new Error('Redis rate-limit command failed.');
    }

    const count = Number(payload.result[0]);
    if (!Number.isFinite(count) || count < 1) throw new Error('Redis returned an invalid rate-limit count.');
    return { allowed: count <= limit, unavailable: false };
  } catch {
    if (process.env.NODE_ENV === 'production') return { allowed: false, unavailable: true };
    return { allowed: localRateLimit(key, limit, windowMs), unavailable: false };
  }
}
