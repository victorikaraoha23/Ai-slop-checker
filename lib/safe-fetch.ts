import { lookup } from 'node:dns/promises';
import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { isIP } from 'node:net';
import { isBlockedIpAddress } from './safe-fetch-ip';
export { isBlockedIpAddress } from './safe-fetch-ip';

const MAX_BYTES = 600_000;
const MAX_REDIRECTS = 5;
const TIMEOUT_MS = 15_000;

export async function resolvePublicAddress(hostname: string, timeoutMs = 5000): Promise<{ address: string; family: number }> {
  const host = hostname.replace(/^\[|\]$/g, '');
  const literalFamily = isIP(host);
  if (literalFamily) {
    if (isBlockedIpAddress(host)) throw new Error('Private or reserved network addresses are blocked.');
    return { address: host, family: literalFamily };
  }
  let dnsTimer: ReturnType<typeof setTimeout> | undefined;
  let answers: Array<{ address: string; family: number }>;
  try {
    answers = await Promise.race([
      lookup(host, { all: true, verbatim: true }) as unknown as Promise<Array<{ address: string; family: number }>>,
      new Promise<never>((_, reject) => {
        dnsTimer = setTimeout(() => reject(new Error('DNS lookup timed out.')), Math.max(1, timeoutMs));
      }),
    ]);
  } finally {
    if (dnsTimer) clearTimeout(dnsTimer);
  }
  if (!answers.length || answers.some((answer) => isBlockedIpAddress(answer.address))) {
    throw new Error('The hostname resolves to a private or reserved network address.');
  }
  return { address: answers[0].address, family: answers[0].family };
}

function requestOnce(url: URL, pinned: { address: string; family: number }, timeoutMs = TIMEOUT_MS): Promise<{ status: number; headers: import('node:http').IncomingHttpHeaders; body: Buffer }> {
  return new Promise((resolve, reject) => {
    const transport = url.protocol === 'https:' ? httpsRequest : httpRequest;
    // Node may ask custom DNS lookup functions for either one address or
    // all addresses (options.all=true, used by its connection selection logic).
    // Return the matching callback shape or Node receives an undefined address.
    const lookupPinned = ((_hostname: string, options: { all?: boolean }, callback: (...args: unknown[]) => void) => {
      if (!pinned.address || ![4, 6].includes(pinned.family) || isIP(pinned.address) !== pinned.family) {
        callback(new Error('The validated DNS address is unavailable.'));
        return;
      }
      if (options?.all) {
        callback(null, [{ address: pinned.address, family: pinned.family }]);
      } else {
        callback(null, pinned.address, pinned.family);
      }
    }) as never;
    const req = transport({
      protocol: url.protocol,
      hostname: url.hostname.replace(/^\[|\]$/g, ''),
      port: url.port || (url.protocol === 'https:' ? 443 : 80),
      path: url.pathname + url.search,
      method: 'GET',
      headers: { 'User-Agent': 'slopcheck/1.0 (+site-check)', Accept: 'text/html,application/xhtml+xml,application/xml,text/plain;q=0.9', 'Accept-Encoding': 'identity' },
      lookup: lookupPinned,
      ...(url.protocol === 'https:' && !isIP(url.hostname.replace(/^\[|\]$/g, '')) ? { servername: url.hostname } : {}),
    }, (res) => {
      const declaredLength = Number(res.headers['content-length'] ?? 0);
      if (declaredLength > MAX_BYTES) {
        res.destroy();
        reject(new Error('The website response exceeds the 600 KB scan limit.'));
        return;
      }
      const chunks: Buffer[] = [];
      let size = 0;
      res.on('data', (chunk: Buffer | string) => {
        const part = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        size += part.length;
        if (size > MAX_BYTES) {
          req.destroy(new Error('The website response exceeds the 600 KB scan limit.'));
          return;
        }
        chunks.push(part);
      });
      res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(chunks) }));
      res.on('error', reject);
    });
    // setTimeout is an idle-socket timeout; also enforce an absolute deadline
    // so a server cannot keep a scan alive by slowly streaming response bytes.
    const absoluteTimer = setTimeout(
      () => req.destroy(new Error('The website request timed out.')),
      Math.max(1, timeoutMs),
    );
    req.on('close', () => clearTimeout(absoluteTimer));
    req.setTimeout(Math.max(1, timeoutMs), () => req.destroy(new Error('The website request timed out.')));
    req.on('error', (error) => {
      clearTimeout(absoluteTimer);
      reject(error);
    });
    req.end();
  });
}

/** Fetch a public website page while pinning each validated DNS result to the socket. */
export async function safeFetchPage(input: string, options: { allowNonHtml?: boolean; allowedHost?: string; allowUrl?: (url: URL) => boolean; timeoutMs?: number } = {}): Promise<{ url: string; html: string; headers: Record<string, string> }> {
  let current = new URL(input);
  const timeoutMs = Number.isFinite(options.timeoutMs)
    ? Math.max(1, Math.min(TIMEOUT_MS, Math.floor(options.timeoutMs as number)))
    : TIMEOUT_MS;
  const deadline = Date.now() + timeoutMs;
  for (let redirects = 0; redirects <= MAX_REDIRECTS; redirects++) {
    if (!['http:', 'https:'].includes(current.protocol) || current.username || current.password) {
      throw new Error('Only public http(s) website URLs are supported.');
    }
    if (current.port && current.port !== (current.protocol === 'https:' ? '443' : '80')) {
      throw new Error('Non-standard website ports are blocked.');
    }
    if (options.allowedHost && current.hostname.toLowerCase() !== options.allowedHost.toLowerCase()) {
      throw new Error('The request attempted to leave the submitted hostname.');
    }
    if (options.allowUrl && !options.allowUrl(current)) {
      throw new Error('The redirect destination is disallowed by robots.txt.');
    }
    const remainingBeforeDns = deadline - Date.now();
    if (remainingBeforeDns <= 0) throw new Error('The website request timed out.');
    const pinned = await resolvePublicAddress(current.hostname, remainingBeforeDns);
    const remainingBeforeRequest = deadline - Date.now();
    if (remainingBeforeRequest <= 0) throw new Error('The website request timed out.');
    const response = await requestOnce(current, pinned, remainingBeforeRequest);
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.location;
      if (!location) throw new Error('The website returned an invalid redirect.');
      if (redirects === MAX_REDIRECTS) throw new Error('The website redirected too many times.');
      current = new URL(location, current);
      continue;
    }
    if (response.status < 200 || response.status >= 300) {
      throw new Error(`Fetch returned ${response.status}. The site may block automated requests.`);
    }
    const contentType = String(response.headers['content-type'] ?? '').toLowerCase();
    if (!options.allowNonHtml && contentType && !contentType.includes('text/html') && !contentType.includes('application/xhtml+xml')) {
      throw new Error('The submitted URL did not return an HTML page.');
    }
    const headers: Record<string, string> = {};
    for (const [key, value] of Object.entries(response.headers)) {
      if (typeof value === 'string') headers[key] = value;
    }
    return { url: current.toString(), html: response.body.toString('utf8'), headers };
  }
  throw new Error('The website redirected too many times.');
}
