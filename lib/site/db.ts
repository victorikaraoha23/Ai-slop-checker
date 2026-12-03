import { neon, type NeonQueryFunction } from '@neondatabase/serverless';

let cached: NeonQueryFunction<false, false> | null = null;

export function getSiteDatabase() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error('Scan storage is not configured.');
  if (!cached) cached = neon(connectionString, { fetchOptions: { cache: 'no-store' } }) as NeonQueryFunction<false, false>;
  return cached;
}
