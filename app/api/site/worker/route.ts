import { NextRequest, NextResponse } from 'next/server';
import {
  claimSiteScan,
  completeSiteScan,
  failSiteScan,
  getSiteScanState,
  updateSiteScanProgress,
} from '@/lib/site/store';
import { runSiteScan } from '@/lib/site/runner';
import { verifyQStashRequest } from '@/lib/site/qstash';
import { logSiteScanEvent } from '@/lib/site/log';

export const runtime = 'nodejs';
export const maxDuration = 30;

export async function POST(req: NextRequest) {
  let scanId = '';
  let leaseToken: string | undefined;
  try {
    const verification = await verifyQStashRequest(req);
    if (!verification.configured) {
      return NextResponse.json({ ok: false, error: 'Queue signature verification is not configured.' }, { status: 503 });
    }
    if (!verification.verified) {
      return NextResponse.json({ ok: false, error: 'Invalid queue signature.' }, { status: 401 });
    }

    const body = JSON.parse(verification.body) as { scanId?: unknown };
    scanId = typeof body.scanId === 'string' ? body.scanId : '';
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(scanId)) {
      return NextResponse.json({ ok: false, error: 'Invalid scan identifier.' }, { status: 400 });
    }

    const claim = await claimSiteScan(scanId);
    if (!claim) {
      const state = await getSiteScanState(scanId);
      if (!state) return NextResponse.json({ ok: false, error: 'Scan not found.' }, { status: 404 });
      if (state.status === 'completed' || state.status === 'failed') {
        return NextResponse.json({ ok: true, status: state.status });
      }
      return NextResponse.json({ ok: false, status: 'already-running' }, { status: 503 });
    }
    leaseToken = claim.lease_token;

    const startedAt = Date.now();
    logSiteScanEvent('started', scanId, { attempt: claim.attempts, host: claim.host });
    const { report, crawl } = await runSiteScan(claim.target_url, (stage, message, progress) => {
      logSiteScanEvent('progress', scanId, {
        stage,
        ...(progress ? { scanned: progress.scanned, discovered: progress.discovered } : {}),
      });
      return updateSiteScanProgress(scanId, claim.lease_token, stage, message, progress);
    }, claim.include_text);
    await completeSiteScan(scanId, claim.lease_token, report, crawl);
    logSiteScanEvent('completed', scanId, { durationMs: Date.now() - startedAt, scanned: crawl.scanned, discovered: crawl.discovered, coverage: crawl.coverage });
    return NextResponse.json({ ok: true, status: 'completed' });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Background scan failed.';
    if (scanId) logSiteScanEvent('worker_error', scanId, { errorType: error instanceof Error ? error.name : 'UnknownError' });
    if (scanId && leaseToken) {
      try {
        const state = await getSiteScanState(scanId);
        const attempts = Number((state as { attempts?: unknown } | null)?.attempts ?? 1);
        await failSiteScan(scanId, 'The website scan could not be completed. Please try again.', attempts >= 4, leaseToken);
      } catch {
        // Let QStash retry; the scan's worker lease expires if persistence is unavailable.
      }
    }
    return NextResponse.json({ ok: false, error: 'Background scan failed.' }, { status: 500 });
  }
}
