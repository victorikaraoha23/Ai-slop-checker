import { allowedByRobots } from './robots-policy';
export { allowedByRobots } from './robots-policy';

/** Normalize URL.hostname values so bracketed IPv6 literals compare consistently. */
export function normalizeHostname(hostname: string): string {
  return hostname.toLowerCase().replace(/^\[|\]$/g, '');
}

export function isAllowedBrowserRequest(rawUrl: string, method: string, host: string, robotsTxt: string): boolean {
  let target: URL;
  try { target = new URL(rawUrl); } catch { return false; }
  if (['data:', 'blob:', 'about:'].includes(target.protocol)) return true;
  const standardPort = !target.port || target.port === (target.protocol === 'https:' ? '443' : '80');
  return !target.username && !target.password &&
    normalizeHostname(target.hostname) === normalizeHostname(host) &&
    standardPort && (method === 'GET' || method === 'HEAD') &&
    (target.protocol === 'http:' || target.protocol === 'https:') &&
    allowedByRobots(robotsTxt, target.pathname + target.search);
}
