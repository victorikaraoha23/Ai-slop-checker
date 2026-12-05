import { NextRequest } from 'next/server';
import { jsonErr, jsonOk, rateLimit, clientIp } from '@/lib/api';
import { getSiteScanEvents, getSiteScanState } from '@/lib/site/store';

export const runtime = 'nodejs';

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ scanId: string }> },
) {
  try {
    const rate = await rateLimit('site-status:' + clientIp(req), 180);
    if (rate.unavailable) return jsonErr('Scan status service is temporarily unavailable.', 503);
    if (!rate.allowed) return jsonErr('Too many status checks. Please wait a moment.', 429);

    const { scanId } = await context.params;
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(scanId)) {
      return jsonErr('Invalid scan identifier.', 400);
    }
    const scan = await getSiteScanState(scanId) as Record<string, unknown> | null;
    if (!scan) return jsonErr('Scan not found or its retention period has ended.', 404);
    const events = await getSiteScanEvents(scanId);
    return jsonOk({
      scanId: scan.id,
      status: scan.status,
      stage: scan.stage,
      progress: {
        discovered: scan.discovered,
        scanned: scan.scanned,
        failed: scan.failed,
        skipped: scan.skipped,
        coverage: scan.coverage,
        complete: scan.crawl_complete,
      },
      report: scan.report ?? null,
      error: scan.status === 'failed' ? 'The website scan could not be completed. Please try again.' : null,
      events,
      createdAt: scan.created_at,
      updatedAt: scan.updated_at,
      completedAt: scan.completed_at,
    });
  } catch {
    return jsonErr('Could not retrieve scan status.', 500);
  }
}
