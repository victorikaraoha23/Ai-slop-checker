import { NextRequest, NextResponse } from 'next/server';
import { getSiteDatabase } from '@/lib/site/db';
import { verifyQStashRequest } from '@/lib/site/qstash';

export const runtime = 'nodejs';
export const maxDuration = 10;

export async function POST(req: NextRequest) {
  const verification = await verifyQStashRequest(req);
  if (!verification.configured) {
    return NextResponse.json({ ok: false, error: 'Queue signature verification is not configured.' }, { status: 503 });
  }
  if (!verification.verified) {
    return NextResponse.json({ ok: false, error: 'Invalid queue signature.' }, { status: 401 });
  }
  try {
    const sql = getSiteDatabase();
    const deleted = await sql.query('DELETE FROM site_scans WHERE expires_at <= now() RETURNING id');
    return NextResponse.json({ ok: true, deleted: deleted.length });
  } catch {
    return NextResponse.json({ ok: false, error: 'Scan cleanup failed.' }, { status: 500 });
  }
}
