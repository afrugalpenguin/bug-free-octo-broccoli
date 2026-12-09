// Sign-in is one passphrase we both know. Get it right and the app sets a
// cookie it signed itself, so there is nothing to store anywhere. Changing
// APP_PASSPHRASE or SESSION_SECRET signs us both out.
//
// Without a database I can't count failed attempts across Vercel's
// functions, so I lean on a long passphrase (at least 4 words, checked here)
// and a fixed one-second wait on every attempt (in the sign-in action).
//
// The proxy runs on the Node runtime in Next 16, so node:crypto is fine here.

import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

export const SESSION_COOKIE = 'fd-session';
export const SESSION_DAYS = 180;
const DAY_MS = 24 * 60 * 60 * 1000;
const VERSION = 'v1';

type Env = Record<string, string | undefined>;
export type AuthConfig = { passphrase: string; secret: string };

// Phone keyboards capitalise the first word and add a trailing space, so I
// compare lower-cased words with single spaces. An accent can arrive as one
// character or as a letter plus a combining mark, so I fold those together too.
const normalise = (s: string) => s.normalize('NFKC').trim().toLowerCase().split(/\s+/).join(' ');
const digest = (s: string) => createHash('sha256').update(s).digest();

// I keep the messages free of the values themselves, so a bad setting never
// ends up in a log.
export function authConfig(env: Env = process.env): AuthConfig {
  const passphrase = (env.APP_PASSPHRASE ?? '').trim();
  const secret = env.SESSION_SECRET ?? '';
  if (normalise(passphrase).split(' ').filter(Boolean).length < 4) {
    throw new Error('APP_PASSPHRASE must be at least 4 words');
  }
  if (secret.length < 32) throw new Error('SESSION_SECRET must be at least 32 characters');
  return { passphrase, secret };
}

export function passphraseMatches(input: string, expected: string) {
  // Hashing first makes both sides the same length, which timingSafeEqual needs.
  return timingSafeEqual(digest(normalise(input)), digest(normalise(expected)));
}

// I sign with a key built from the secret and a hash of the passphrase, so
// changing either one breaks every cookie already out there. The passphrase
// is normalised first, so fixing its case or spacing doesn't sign us out.
function mac({ passphrase, secret }: AuthConfig, payload: string) {
  const key = createHmac('sha256', secret).update(digest(normalise(passphrase))).digest();
  return createHmac('sha256', key).update(payload).digest('base64url');
}

export function makeSessionToken(auth: AuthConfig, now = Date.now()) {
  const payload = `${VERSION}.${now + SESSION_DAYS * DAY_MS}`;
  return `${payload}.${mac(auth, payload)}`;
}

// A cookie is whatever the browser sends, so I check its shape before
// trusting any of it, and return false rather than throw on anything odd.
// Fifteen digits is enough for any millisecond date I'll ever sign.
const EXPIRY = /^\d{1,15}$/;

export function sessionValid(auth: AuthConfig, token: string | undefined, now = Date.now()) {
  if (typeof token !== 'string') return false;
  const parts = token.split('.');
  if (parts.length !== 3) return false;
  const [version, exp, got] = parts;
  if (version !== VERSION || !EXPIRY.test(exp)) return false;
  const want = Buffer.from(mac(auth, `${version}.${exp}`));
  const gotBytes = Buffer.from(got);
  // The length of a good mac is no secret, so checking it first is fine and
  // keeps timingSafeEqual from throwing.
  if (want.length !== gotBytes.length || !timingSafeEqual(want, gotBytes)) return false;
  return Number(exp) > now;
}
