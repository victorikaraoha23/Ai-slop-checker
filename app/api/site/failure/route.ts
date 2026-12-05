import { NextRequest, NextResponse } from 'next/server';
import { failSiteScan } from '@/lib/site/store';
import { verifyQStashRequest } from '@/lib/site/qstash';
import { logSiteScanEvent } from '@/lib/site/log';

export const runtime = 'nodejs';
export const maxDuration = 10;

export async function POST(req: NextRequest) {
  let verification: Awaited<ReturnType<typeof verifyQStashRequest>>;
  try {
    verification = await verifyQStashRequest(req);
  } catch {
    return NextResponse.json({ ok: false, error: 'Could not verify queue delivery.' }, { status: 503 });
  }
  if (!verification.configured) {
    return NextResponse.json({ ok: false, error: 'Queue signature verification is not configured.' }, { status: 503 });
  }
  if (!verification.verified) {
    return NextResponse.json({ ok: false, error: 'Invalid queue signature.' }, { status: 401 });
  }

  const scanId = req.nextUrl.searchParams.get('scanId') ?? '';
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(scanId)) {
    return NextResponse.json({ ok: false, error: 'Invalid scan identifier.' }, { status: 400 });
  }
  try {
    await failSiteScan(scanId, 'The website scan could not be completed. Please try again.', true);
    logSiteScanEvent('delivery_exhausted', scanId);
    return NextResponse.json({ ok: true, status: 'failed' });
  } catch {
    return NextResponse.json({ ok: false, error: 'Could not finalize failed scan.' }, { status: 500 });
  }
}
