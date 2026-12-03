type ScanLogFields = Record<string, string | number | boolean | null | undefined>;

export function logSiteScanEvent(event: string, scanId: string, fields: ScanLogFields = {}): void {
  console.info(JSON.stringify({
    event: 'site_scan.' + event,
    requestId: scanId,
    scanId,
    timestamp: new Date().toISOString(),
    ...fields,
  }));
}
