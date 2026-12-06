/** Canonical public host label used in scan reports and API responses. */
export function siteHostLabel(hostname: string): string {
  return hostname.replace(/^www\\./, '');
}

/** Accept UUIDs generated for persisted site scans, including future UUID versions. */
export function isScanId(value: unknown): value is string {
  return typeof value === 'string' &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}
