// Fetches a recipe page for the importer, on the server. A URL pasted into the
// app is someone else's input, so I refuse anything that could reach my own
// network or the host's metadata service, check again on every redirect, and
// cap the time and size so a hostile page cannot tie the server up.

import { lookup as dnsLookup } from 'node:dns/promises';
import { isIP } from 'node:net';

export type LookupFn = (hostname: string) => Promise<{ address: string; family: number }[]>;

export interface FetchOptions {
  lookup?: LookupFn;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  maxBytes?: number;
  maxRedirects?: number;
}

export interface FetchedPage {
  url: string;
  html: string;
  contentType: string;
  truncated: boolean;
}

export type SafeFetchCode =
  | 'bad_url' | 'blocked_host' | 'dns_failed' | 'too_many_redirects' | 'timeout'
  | 'network' | 'http_error' | 'not_html';

export class SafeFetchError extends Error {
  code: SafeFetchCode;
  constructor(code: SafeFetchCode, message: string) {
    super(message);
    this.name = 'SafeFetchError';
    this.code = code;
  }
}

// A generic agent on purpose: nothing about me or the app's users goes out.
export const USER_AGENT = 'Mozilla/5.0 (compatible; RecipeImporter/1.0)';

const defaultLookup: LookupFn = (h) => dnsLookup(h, { all: true, verbatim: true });

function parseV4(s: string): number[] | null {
  const parts = s.split('.');
  if (parts.length !== 4) return null;
  const n = parts.map((p) => (/^\d{1,3}$/.test(p) ? Number(p) : NaN));
  return n.every((x) => x >= 0 && x <= 255) ? n : null;
}

function privateV4([a, b, c]: number[]): boolean {
  return (
    a === 0 || // "this" network
    a === 10 ||
    a === 127 ||
    (a === 169 && b === 254) || // link-local, where cloud metadata lives
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 100 && b >= 64 && b <= 127) || // CGNAT
    (a === 192 && b === 0 && (c === 0 || c === 2)) ||
    (a === 198 && (b === 18 || b === 19)) ||
    (a === 198 && b === 51 && c === 100) ||
    (a === 203 && b === 0 && c === 113) ||
    a >= 224 // multicast, reserved and broadcast
  );
}

function parseV6(input: string): number[] | null {
  let s = input;
  const lastColon = s.lastIndexOf(':');
  const tail = s.slice(lastColon + 1);
  if (tail.includes('.')) {
    const v4 = parseV4(tail);
    if (!v4) return null;
    s = `${s.slice(0, lastColon + 1)}${((v4[0] << 8) | v4[1]).toString(16)}:${((v4[2] << 8) | v4[3]).toString(16)}`;
  }
  const halves = s.split('::');
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(':') : [];
  const rest = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
  const fill = 8 - head.length - rest.length;
  if (halves.length === 1 ? fill !== 0 : fill < 1) return null;
  const groups = [...head, ...Array<string>(halves.length === 2 ? fill : 0).fill('0'), ...rest];
  const n = groups.map((g) => (/^[0-9a-f]{1,4}$/.test(g) ? parseInt(g, 16) : NaN));
  return n.length === 8 && n.every((x) => Number.isFinite(x)) ? n : null;
}

const v4From = (hi: number, lo: number) => [hi >> 8, hi & 255, lo >> 8, lo & 255];

function privateV6(w: number[]): boolean {
  const zeroTo = (k: number) => w.slice(0, k).every((x) => x === 0);
  if (zeroTo(8)) return true; // ::
  if (zeroTo(7) && w[7] === 1) return true; // ::1
  if (zeroTo(5) && w[5] === 0xffff) return privateV4(v4From(w[6], w[7])); // ::ffff:a.b.c.d
  if (zeroTo(6)) return privateV4(v4From(w[6], w[7])); // old IPv4-compatible form
  if (w[0] === 0x64 && w[1] === 0xff9b) return w[2] !== 0 || privateV4(v4From(w[6], w[7])); // NAT64
  if (w[0] === 0x2002) return privateV4(v4From(w[1], w[2])); // 6to4
  if (w[0] === 0x2001 && w[1] === 0) return true; // Teredo hides the real address
  if (w[0] === 0x2001 && w[1] === 0xdb8) return true; // documentation
  if (w[0] === 0x100 && zeroTo(4)) return true; // discard prefix
  if ((w[0] & 0xfe00) === 0xfc00) return true; // ULA fc00::/7
  if ((w[0] & 0xffc0) === 0xfe80 || (w[0] & 0xffc0) === 0xfec0) return true; // link- and site-local
  if ((w[0] & 0xff00) === 0xff00) return true; // multicast
  return false;
}

// True for anything I will not connect to. Something that is not an IP
// address at all also counts, so a parsing slip refuses rather than allows.
export function isPrivateAddress(ip: string): boolean {
  let s = ip.trim().toLowerCase();
  if (s.startsWith('[') && s.endsWith(']')) s = s.slice(1, -1);
  const zone = s.indexOf('%');
  if (zone >= 0) s = s.slice(0, zone);
  const v = isIP(s);
  if (v === 4) {
    const p = parseV4(s);
    return p ? privateV4(p) : true;
  }
  if (v === 6) {
    const w = parseV6(s);
    return w ? privateV6(w) : true;
  }
  return true;
}

async function assertPublic(u: URL, lookup: LookupFn): Promise<void> {
  if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new SafeFetchError('bad_url', 'Only http and https links work.');
  if (u.username || u.password) throw new SafeFetchError('bad_url', 'Links with a login in them are not allowed.');
  // Web pages live on the default ports; anything else is more likely a probe.
  if (u.port && u.port !== '80' && u.port !== '443') throw new SafeFetchError('blocked_host', 'That port is not allowed.');
  let host = u.hostname.toLowerCase().replace(/\.$/, '');
  if (host.startsWith('[') && host.endsWith(']')) host = host.slice(1, -1);
  if (!host || host === 'localhost' || /\.(?:localhost|local|internal|home\.arpa)$/.test(host)) {
    throw new SafeFetchError('blocked_host', 'That address is not allowed.');
  }
  if (isIP(host)) {
    if (isPrivateAddress(host)) throw new SafeFetchError('blocked_host', 'That address is not allowed.');
    return;
  }
  let addrs: { address: string }[];
  try {
    addrs = await lookup(host);
  } catch {
    throw new SafeFetchError('dns_failed', 'Could not find that site.');
  }
  // Every address has to be public: one private record is enough to refuse.
  if (!addrs.length || addrs.some((a) => isPrivateAddress(a.address))) {
    throw new SafeFetchError('blocked_host', 'That address is not allowed.');
  }
}

async function readCapped(res: Response, max: number): Promise<{ bytes: Uint8Array; truncated: boolean }> {
  if (!res.body) {
    const buf = new Uint8Array(await res.arrayBuffer());
    return buf.length > max ? { bytes: buf.slice(0, max), truncated: true } : { bytes: buf, truncated: false };
  }
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  let truncated = false;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (total + value.length > max) {
      chunks.push(value.slice(0, max - total));
      total = max;
      truncated = true;
      await reader.cancel().catch(() => undefined);
      break;
    }
    chunks.push(value);
    total += value.length;
  }
  const bytes = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) { bytes.set(c, off); off += c.length; }
  return { bytes, truncated };
}

function decode(bytes: Uint8Array, contentType: string): string {
  const charset = contentType.match(/charset\s*=\s*"?([\w-]+)/i)?.[1];
  try {
    return new TextDecoder(charset ?? 'utf-8').decode(bytes);
  } catch {
    return new TextDecoder('utf-8').decode(bytes);
  }
}

export async function fetchRecipePage(url: string, opts: FetchOptions = {}): Promise<FetchedPage> {
  const lookup = opts.lookup ?? defaultLookup;
  const doFetch = opts.fetchImpl ?? fetch;
  const maxBytes = opts.maxBytes ?? 2 * 1024 * 1024;
  const maxRedirects = opts.maxRedirects ?? 3;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), opts.timeoutMs ?? 8000);

  try {
    let current: URL;
    try {
      current = new URL(url);
    } catch {
      throw new SafeFetchError('bad_url', 'That does not look like a link.');
    }
    for (let hop = 0; ; hop++) {
      await assertPublic(current, lookup);
      let res: Response;
      try {
        res = await doFetch(current.toString(), {
          redirect: 'manual',
          signal: ctrl.signal,
          headers: { 'user-agent': USER_AGENT, accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.1' },
        });
      } catch {
        if (ctrl.signal.aborted) throw new SafeFetchError('timeout', 'The site took too long to answer.');
        throw new SafeFetchError('network', 'Could not reach that site.');
      }

      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get('location');
        await res.body?.cancel().catch(() => undefined);
        if (!loc) throw new SafeFetchError('http_error', `The site answered ${res.status} with nowhere to go.`);
        if (hop >= maxRedirects) throw new SafeFetchError('too_many_redirects', 'The link redirected too many times.');
        try {
          current = new URL(loc, current);
        } catch {
          throw new SafeFetchError('bad_url', 'The site redirected to a broken link.');
        }
        continue;
      }
      if (!res.ok) {
        await res.body?.cancel().catch(() => undefined);
        throw new SafeFetchError('http_error', `The site answered ${res.status}.`);
      }
      const contentType = res.headers.get('content-type') ?? '';
      if (!/^\s*(?:text\/html|application\/xhtml\+xml)\b/i.test(contentType)) {
        await res.body?.cancel().catch(() => undefined);
        throw new SafeFetchError('not_html', 'That link is not a web page.');
      }
      let body: { bytes: Uint8Array; truncated: boolean };
      try {
        body = await readCapped(res, maxBytes);
      } catch {
        if (ctrl.signal.aborted) throw new SafeFetchError('timeout', 'The site took too long to answer.');
        throw new SafeFetchError('network', 'The download broke off.');
      }
      return { url: current.toString(), html: decode(body.bytes, contentType), contentType, truncated: body.truncated };
    }
  } finally {
    clearTimeout(timer);
  }
}
