import { getSiteDatabase } from './db';
import type { CrawlResult } from './crawl';
import type { SiteScanReport } from './contracts';

export interface ScanRecord {
  id: string;
  target_url: string;
  host: string;
  status: 'queued' | 'running' | 'completed' | 'failed';
  stage: string;
  attempts: number;
  include_text: boolean;
  lease_expires_at: string | null;
  lease_token: string;
}

export async function createSiteScan(url: string, host: string, includeText = true): Promise<string> {
  const sql = getSiteDatabase();
  const rows = await sql`
    WITH created AS (
      INSERT INTO site_scans (target_url, host, include_text)
      VALUES (${url}, ${host}, ${includeText})
      RETURNING id
    )
    INSERT INTO site_scan_events (scan_id, stage, message)
    SELECT id, 'queued', 'Scan accepted and queued.' FROM created
    RETURNING scan_id
  `;
  const id = rows[0]?.scan_id;
  if (typeof id !== 'string') throw new Error('Could not create the scan record.');
  return id;
}

export async function setQStashMessageId(scanId: string, messageId: string): Promise<void> {
  const sql = getSiteDatabase();
  await sql`
    UPDATE site_scans SET qstash_message_id = ${messageId}, updated_at = now()
    WHERE id = ${scanId}::uuid AND status = 'queued'
  `;
}

export async function claimSiteScan(scanId: string): Promise<ScanRecord | null> {
  const sql = getSiteDatabase();
  const rows = await sql`
    UPDATE site_scans
    SET status = 'running',
        stage = 'crawling',
        attempts = attempts + 1,
        started_at = COALESCE(started_at, now()),
        lease_expires_at = now() + interval '35 seconds',
        lease_token = gen_random_uuid(),
        updated_at = now(),
        error_message = NULL
    WHERE id = ${scanId}::uuid
      AND status IN ('queued', 'running')
      AND (lease_expires_at IS NULL OR lease_expires_at < now())
    RETURNING id, target_url, host, status, stage, attempts, include_text,
              lease_expires_at, lease_token
  `;
  return (rows[0] as ScanRecord | undefined) ?? null;
}

export async function getSiteScanState(scanId: string) {
  const sql = getSiteDatabase();
  const rows = await sql`
    SELECT id, target_url, host, status, stage, discovered, scanned, failed, skipped,
           coverage, crawl_complete, robots_status, error_message, report,
           attempts, created_at, updated_at, started_at, completed_at, expires_at,
           lease_expires_at
    FROM site_scans
    WHERE id = ${scanId}::uuid
      AND expires_at > now()
    LIMIT 1
  `;
  return rows[0] ?? null;
}

export async function getSiteScanEvents(scanId: string) {
  const sql = getSiteDatabase();
  return sql`
    SELECT stage, message, metadata, created_at
    FROM site_scan_events
    WHERE scan_id = ${scanId}::uuid
    ORDER BY created_at DESC
    LIMIT 12
  `;
}

export async function updateSiteScanProgress(
  scanId: string,
  leaseToken: string,
  stage: string,
  message: string,
  crawl?: Pick<CrawlResult, 'discovered' | 'scanned' | 'failed' | 'skipped' | 'coverage' | 'complete' | 'robotsTxt'>,
): Promise<void> {
  const sql = getSiteDatabase();
  if (crawl) {
    const metadata = {
      discovered: crawl.discovered, scanned: crawl.scanned, failed: crawl.failed,
      skipped: crawl.skipped, coverage: crawl.coverage,
    };
    await sql`
      WITH updated AS (
        UPDATE site_scans
        SET stage = ${stage},
            discovered = ${crawl.discovered}, scanned = ${crawl.scanned},
            failed = ${crawl.failed}, skipped = ${crawl.skipped},
            coverage = ${crawl.coverage}, crawl_complete = ${crawl.complete},
            robots_status = ${crawl.robotsTxt},
            lease_expires_at = now() + interval '35 seconds',
            updated_at = now()
        WHERE id = ${scanId}::uuid
          AND status = 'running'
          AND lease_token = ${leaseToken}::uuid
          AND lease_expires_at > now()
        RETURNING id
      )
      INSERT INTO site_scan_events (scan_id, stage, message, metadata)
      SELECT id, ${stage}, ${message}, ${JSON.stringify(metadata)}::jsonb
      FROM updated
    `;
    return;
  }
  await sql`
    WITH updated AS (
      UPDATE site_scans
      SET stage = ${stage},
          lease_expires_at = now() + interval '35 seconds',
          updated_at = now()
      WHERE id = ${scanId}::uuid
        AND status = 'running'
        AND lease_token = ${leaseToken}::uuid
        AND lease_expires_at > now()
      RETURNING id
    )
    INSERT INTO site_scan_events (scan_id, stage, message)
    SELECT id, ${stage}, ${message}
    FROM updated
  `;
}

export async function completeSiteScan(
  scanId: string,
  leaseToken: string,
  report: SiteScanReport,
  crawl: CrawlResult,
): Promise<void> {
  const sql = getSiteDatabase();
  const pageRows = new Map<string, {
    page_url: string; depth: number; status: string; title: string | null;
    error: string | null; links_found: number; findings: unknown[]; good_marks: unknown[];
  }>();
  for (const page of crawl.pages) {
    const audit = report.pageAudits.find((item) => item.url === page.url);
    const row = {
      page_url: page.url,
      depth: page.depth,
      status: page.status,
      title: page.title ?? null,
      error: page.error ?? null,
      links_found: page.linksFound,
      findings: audit?.findings ?? [],
      good_marks: audit?.goodMarks ?? [],
    };
    const existing = pageRows.get(page.url);
    if (!existing || (existing.status !== 'scanned' && row.status === 'scanned')) pageRows.set(page.url, row);
  }
  const pages = [...pageRows.values()];
  const savedPages = await sql`
    WITH completed AS (
      UPDATE site_scans
      SET status = 'completed', stage = 'completed',
          discovered = ${crawl.discovered}, scanned = ${crawl.scanned},
          failed = ${crawl.failed}, skipped = ${crawl.skipped},
          coverage = ${crawl.coverage}, crawl_complete = ${crawl.complete},
          robots_status = ${crawl.robotsTxt},
          report = ${JSON.stringify(report.data)}::jsonb,
          completed_at = now(), updated_at = now(), lease_expires_at = NULL,
          lease_token = NULL, error_message = NULL
      WHERE id = ${scanId}::uuid
        AND status = 'running'
        AND lease_token = ${leaseToken}::uuid
        AND lease_expires_at > now()
      RETURNING id
    )
    INSERT INTO site_scan_pages (
      scan_id, page_url, depth, status, title, error, links_found, findings, good_marks
    )
    SELECT completed.id, page.page_url, page.depth, page.status, page.title, page.error,
           page.links_found, page.findings, page.good_marks
    FROM completed
    CROSS JOIN jsonb_to_recordset(${JSON.stringify(pages)}::jsonb) AS page(
      page_url text, depth smallint, status text, title text, error text,
      links_found integer, findings jsonb, good_marks jsonb
    )
    ON CONFLICT (scan_id, page_url) DO UPDATE SET
      depth = EXCLUDED.depth, status = EXCLUDED.status, title = EXCLUDED.title,
      error = EXCLUDED.error, links_found = EXCLUDED.links_found,
      findings = EXCLUDED.findings, good_marks = EXCLUDED.good_marks,
      updated_at = now()
    RETURNING scan_id
  `;
  if (!savedPages.length) {
    throw new Error('Scan lease was lost or report could not be committed.');
  }
  await sql`
    INSERT INTO site_scan_events (scan_id, stage, message, metadata)
    VALUES (${scanId}::uuid, 'completed', 'Website scan completed.',
      ${JSON.stringify({ discovered: crawl.discovered, scanned: crawl.scanned, coverage: crawl.coverage })}::jsonb)
  `;
}

export async function failSiteScan(
  scanId: string,
  message: string,
  terminal: boolean,
  leaseToken?: string,
): Promise<void> {
  const sql = getSiteDatabase();
  const safeMessage = message.slice(0, 300);
  if (leaseToken) {
    await sql`
      WITH updated AS (
        UPDATE site_scans
        SET status = ${terminal ? 'failed' : 'queued'},
            stage = ${terminal ? 'failed' : 'retrying'},
            error_message = ${safeMessage},
            lease_expires_at = NULL,
            lease_token = NULL,
            updated_at = now()
        WHERE id = ${scanId}::uuid
          AND status = 'running'
          AND lease_token = ${leaseToken}::uuid
          AND lease_expires_at > now()
        RETURNING id
      )
      INSERT INTO site_scan_events (scan_id, stage, message)
      SELECT id, ${terminal ? 'failed' : 'retrying'}, ${safeMessage}
      FROM updated
    `;
    return;
  }

  // QStash's terminal callback has no worker lease token. It may only
  // finalize a queued scan, never a worker that has already claimed it.
  await sql`
    WITH updated AS (
      UPDATE site_scans
      SET status = 'failed', stage = 'failed',
          error_message = ${safeMessage},
          lease_expires_at = NULL, lease_token = NULL,
          updated_at = now()
      WHERE id = ${scanId}::uuid AND status = 'queued'
      RETURNING id
    )
    INSERT INTO site_scan_events (scan_id, stage, message)
    SELECT id, 'failed', ${safeMessage}
    FROM updated
  `;
}
