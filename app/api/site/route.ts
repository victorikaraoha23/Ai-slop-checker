import { Client } from '@upstash/qstash';
import { NextRequest } from 'next/server';
import { apiErrorResponse, jsonErr, jsonOk, normalizeUrl, rateLimit, readJsonStrict, clientIp, asString } from '@/lib/api';
import { createSiteScan, failSiteScan, claimSiteScan, completeSiteScan, setQStashMessageId, updateSiteScanProgress } from '@/lib/site/store';
import { runSiteScan } from '@/lib/site/runner';
import { logSiteScanEvent } from '@/lib/site/log';
import { siteHostLabel } from '@/lib/site/identity';

export const maxDuration = 30;

export async function POST(req: NextRequest) {
  try {
    const rate = await rateLimit('site:' + clientIp(req), 20);
    if (rate.unavailable) return jsonErr('Scan service is temporarily unavailable. Please try again shortly.', 503, 'RATE_LIMIT_UNAVAILABLE');
    if (!rate.allowed) return jsonErr('You have started too many scans. Please wait a minute and try again.', 429, 'RATE_LIMITED');

    const body = await readJsonStrict(req);
    const rawUrl = asString(body.url, 2048).trim();
    if (/^[a-z][a-z0-9+.-]*:\/\//i.test(rawUrl) && !/^https?:\/\//i.test(rawUrl)) {
      return jsonErr('Only public HTTP(S) website URLs are supported.', 400);
    }
    let url: string;
    try {
      url = normalizeUrl(rawUrl);
    } catch (error) {
      return jsonErr(error instanceof Error ? error.message : 'Enter a valid public website URL.', 400);
    }
    const host = new URL(url).hostname.replace(/^www\./, '');

    if (!process.env.DATABASE_URL) {
      return jsonErr('Website scanning is temporarily unavailable. Please try again later.', 503, 'STORAGE_UNAVAILABLE');
    }

    const qstashToken = process.env.QSTASH_TOKEN;
    const qstashUrl = process.env.QSTASH_URL;
    const appBaseUrl = process.env.APP_BASE_URL;
    const production = process.env.VERCEL_ENV === 'production' || (!process.env.VERCEL_ENV && process.env.NODE_ENV === 'production');
    if (production && (!qstashToken || !qstashUrl || !appBaseUrl)) {
      return jsonErr('Website scanning is temporarily unavailable. Please try again later.', 503, 'QUEUE_UNAVAILABLE');
    }

    const scanId = await createSiteScan(url, host, body.include_text !== false);
    logSiteScanEvent('accepted', scanId, { host, mode: qstashToken && qstashUrl && appBaseUrl ? 'queued' : 'inline' });

    if (qstashToken && qstashUrl && appBaseUrl) {
      try {
        const base = new URL(appBaseUrl);
        if (base.protocol !== 'https:') throw new Error('The configured application URL must use HTTPS.');
        const client = new Client({ token: qstashToken, baseUrl: qstashUrl });
        const message = await client.publishJSON({
          url: new URL('/api/site/worker', base).toString(),
          failureCallback: new URL('/api/site/failure?scanId=' + encodeURIComponent(scanId), base).toString(),
          body: { scanId },
          retries: 3,
          retryDelay: '5000 * pow(2, retried)',
          timeout: 25,
          flowControl: { key: 'site-scan-workers', parallelism: 2, rate: 6, period: '1m' },
          deduplicationId: 'site-scan-' + scanId,
          label: 'site-scan',
        });
        try {
          await setQStashMessageId(scanId, message.messageId);
        } catch {
          // The message is already durable in QStash; delivery can still complete the scan.
        }
        logSiteScanEvent('queued', scanId, { messageId: message.messageId });
        return jsonOk({ scanId, status: 'queued' as const }, 202);
      } catch {
        await failSiteScan(scanId, 'The scan could not be queued. Please try again.', true);
        return jsonErr('The scan could not be queued. Please try again.', 503, 'QUEUE_PUBLISH_FAILED');
      }
    }

    // Local development and protected Vercel previews can run a bounded
    // inline scan. Production always requires the durable queue above.
    const claim = await claimSiteScan(scanId);
    if (!claim) return jsonErr('The scan could not be started.', 503);
    try {
      const { report, crawl } = await runSiteScan(
        url,
        (stage, message, progress) => updateSiteScanProgress(scanId, claim.lease_token, stage, message, progress),
        claim.include_text,
      );
      await completeSiteScan(scanId, claim.lease_token, report, crawl);
      logSiteScanEvent('completed', scanId, { scanned: crawl.scanned, discovered: crawl.discovered, coverage: crawl.coverage });
      return jsonOk({ scanId, status: 'completed' as const, report: report.data });
    } catch (error) {
      await failSiteScan(scanId, 'The website scan could not be completed. Please try again.', true, claim.lease_token);
      logSiteScanEvent('failed', scanId, { errorType: error instanceof Error ? error.name : 'UnknownError' });
      return jsonErr('The website scan could not be completed. Please try again.', 422, 'SCAN_FAILED');
    }
  } catch (error) {
    return apiErrorResponse(error, 'Could not start the website scan. Please try again.');
  }
}
