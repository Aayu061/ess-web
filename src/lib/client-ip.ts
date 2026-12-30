import 'server-only';
import { createHash } from 'node:crypto';
import { isIPv4, isIPv6 } from 'node:net';

const visitorIp = (headers: Headers) => headers.get('x-forwarded-for')?.split(',')[0]?.trim() || headers.get('x-real-ip')?.trim();
const fingerprint = (ip: string, salt: string) => createHash('sha256').update(`${ip}${salt}`).digest('hex');

/**
 * A one-way fingerprint of the visitor's IP address, so PYS can slow down someone guessing
 * tracking codes or flooding the forms, without ever storing the address itself.
 */
export function hashClientIp(headers: Headers, salt: string): string | undefined {
  const ip = visitorIp(headers);
  return ip ? fingerprint(ip, salt) : undefined;
}

/**
 * The part of an address that stands for one connection: an IPv4 address as it is (also when written as IPv6,
 * ::ffff:1.2.3.4), or the /64 of an IPv6 address, because one IPv6 connection can use any address inside its /64.
 * Undefined for anything that is not an address.
 */
export function connectionIp(ip: string): string | undefined {
  if (isIPv4(ip)) return ip;
  if (!isIPv6(ip)) return undefined;
  // The URL parser writes every IPv6 address one way: lower case, no leading zeros, hex only (no zone allowed).
  const [head, tail] = new URL(`http://[${ip.split('%')[0]}]`).hostname.slice(1, -1).split('::');
  const left = head ? head.split(':') : [];
  const right = tail ? tail.split(':') : [];
  const groups = [...left, ...Array<string>(8 - left.length - right.length).fill('0'), ...right];
  if (groups.slice(0, 6).join(':') === '0:0:0:0:0:ffff') {
    return groups.slice(6).flatMap((g) => [parseInt(g, 16) >> 8, parseInt(g, 16) & 255]).join('.');
  }
  return `${groups.slice(0, 4).join(':')}::/64`;
}

/**
 * hashClientIp for the sign-in limits (S14 R2.5), counted per connection. Separate, because the fingerprints that
 * hashClientIp gives its other callers are already stored and must not change.
 */
export function hashConnectionIp(headers: Headers, salt: string): string | undefined {
  const ip = connectionIp(visitorIp(headers) ?? '');
  return ip ? fingerprint(ip, salt) : undefined;
}
