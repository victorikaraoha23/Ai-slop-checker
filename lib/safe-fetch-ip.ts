import { isIP } from 'node:net';

function blockedIpv4(ip: string): boolean {
  const n = ip.split('.').map(Number);
  if (n.length !== 4 || n.some((v) => !Number.isInteger(v) || v < 0 || v > 255)) return true;
  const [a, b, c] = n;
  return a === 0 || a === 10 || a === 127 || a >= 224 ||
    (a === 192 && b === 88 && c === 99) ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 192 && b === 0 && (c === 0 || c === 2)) ||
    (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) ||
    (a === 203 && b === 0 && c === 113);
}

function ipv6Words(ip: string): number[] | null {
  let value = ip.toLowerCase().split('%')[0];
  if (value.includes('.')) {
    const last = value.slice(value.lastIndexOf(':') + 1);
    if (isIP(last) !== 4) return null;
    const octets = last.split('.').map(Number);
    value = value.slice(0, value.lastIndexOf(':')) + ':' +
      (((octets[0] << 8) | octets[1]).toString(16)) + ':' +
      (((octets[2] << 8) | octets[3]).toString(16));
  }
  const halves = value.split('::');
  if (halves.length > 2) return null;
  const left = halves[0] ? halves[0].split(':') : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
  const missing = 8 - left.length - right.length;
  if ((halves.length === 1 && missing !== 0) || (halves.length === 2 && missing < 1)) return null;
  const parts = [...left, ...Array(missing).fill('0'), ...right];
  if (parts.length !== 8 || parts.some((p) => !/^[0-9a-f]{1,4}$/.test(p))) return null;
  return parts.map((p) => parseInt(p, 16));
}

/** Returns true unless the address is an accepted globally routable address. */
export function isBlockedIpAddress(ip: string): boolean {
  const family = isIP(ip);
  if (family === 4) return blockedIpv4(ip);
  if (family !== 6) return true;
  const words = ipv6Words(ip);
  if (!words) return true;
  if (words.slice(0, 5).every((value) => value === 0) && words[5] === 0xffff) {
    return blockedIpv4([
      words[6] >> 8,
      words[6] & 255,
      words[7] >> 8,
      words[7] & 255,
    ].join('.'));
  }
  // Only globally-routable unicast IPv6 (2000::/3) is accepted.
  return (words[0] & 0xe000) !== 0x2000 ||
    (words[0] === 0x2001 && (words[1] <= 0x01ff || words[1] === 0x0db8)) ||
    words[0] === 0x2002 ||
    (words[0] === 0x3fff && (words[1] & 0xf000) === 0);
}
