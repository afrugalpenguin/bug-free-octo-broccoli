import { createHash, createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  authConfig,
  makeSessionToken,
  passphraseMatches,
  SESSION_DAYS,
  sessionValid,
  type AuthConfig,
} from './passphrase';

const SECRET = 's'.repeat(32);
const PHRASE = 'one two three four';
const AUTH = { passphrase: PHRASE, secret: SECRET };
const DAY = 24 * 60 * 60 * 1000;

// The same key derivation as passphrase.ts, written out again so I can sign
// payloads the app would never make. PHRASE is already normalised.
function realMac({ passphrase, secret }: AuthConfig, payload: string) {
  const key = createHmac('sha256', secret).update(createHash('sha256').update(passphrase).digest()).digest();
  return createHmac('sha256', key).update(payload).digest('base64url');
}

describe('authConfig', () => {
  it('needs a passphrase of at least 4 words and a 32-character secret', () => {
    expect(() => authConfig({ APP_PASSPHRASE: 'too short pass', SESSION_SECRET: SECRET })).toThrow(/4 words/);
    expect(() => authConfig({ APP_PASSPHRASE: PHRASE, SESSION_SECRET: 'short' })).toThrow(/32/);
    expect(() => authConfig({})).toThrow();
    expect(authConfig({ APP_PASSPHRASE: PHRASE, SESSION_SECRET: SECRET })).toEqual(AUTH);
  });

  it('never puts either secret in its errors', () => {
    const phrase = 'hunter two three';
    const secret = 'tiny-secret';
    for (const env of [
      { APP_PASSPHRASE: phrase, SESSION_SECRET: SECRET },
      { APP_PASSPHRASE: PHRASE, SESSION_SECRET: secret },
    ]) {
      let msg = '';
      try {
        authConfig(env);
      } catch (e) {
        msg = (e as Error).message;
      }
      expect(msg).not.toBe('');
      expect(msg).not.toContain(phrase);
      expect(msg).not.toContain(secret);
      expect(msg).not.toContain(SECRET);
      expect(msg).not.toContain(PHRASE);
    }
  });
});

describe('passphraseMatches', () => {
  it('matches, ignoring case and extra spaces a phone keyboard adds', () => {
    expect(passphraseMatches('One two  three four ', PHRASE)).toBe(true);
    expect(passphraseMatches('\tONE two\nthree   four', PHRASE)).toBe(true);
  });
  it('matches an accent typed as one character or as a letter plus a combining mark', () => {
    const nfc = 'café two three four';
    const nfd = 'café two three four';
    expect(passphraseMatches(nfd, nfc)).toBe(true);
    expect(passphraseMatches(nfc, nfd)).toBe(true);
  });
  it('does not match anything else', () => {
    expect(passphraseMatches('one two three five', PHRASE)).toBe(false);
    expect(passphraseMatches('onetwothreefour', PHRASE)).toBe(false);
    expect(passphraseMatches('', PHRASE)).toBe(false);
  });
});

describe('session token', () => {
  it('looks like v1.<exp>.<mac> and lasts 180 days', () => {
    expect(SESSION_DAYS).toBe(180);
    const [v, exp, mac] = makeSessionToken(AUTH, 1000).split('.');
    expect(v).toBe('v1');
    expect(Number(exp)).toBe(1000 + 180 * DAY);
    expect(mac).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  it('is valid until it expires', () => {
    const t = makeSessionToken(AUTH, 0);
    expect(sessionValid(AUTH, t, 1)).toBe(true);
    expect(sessionValid(AUTH, t, SESSION_DAYS * DAY - 1)).toBe(true);
    expect(sessionValid(AUTH, t, SESSION_DAYS * DAY)).toBe(false);
    expect(sessionValid(AUTH, t, SESSION_DAYS * DAY + 1)).toBe(false);
  });

  it('is refused if the expiry or the mac is tampered with', () => {
    const t = makeSessionToken(AUTH, 0);
    const [v, exp, mac] = t.split('.');
    expect(sessionValid(AUTH, `${v}.${Number(exp) + DAY * 1000}.${mac}`, 1)).toBe(false);
    const flipped = (mac[0] === 'A' ? 'B' : 'A') + mac.slice(1);
    expect(sessionValid(AUTH, `${v}.${exp}.${flipped}`, 1)).toBe(false);
    expect(sessionValid(AUTH, `${v}.${exp}.${mac.slice(1)}`, 1)).toBe(false);
    expect(sessionValid(AUTH, `${v}.${exp}.${mac}x`, 1)).toBe(false);
    expect(sessionValid(AUTH, `${v}.${exp}.`, 1)).toBe(false);
  });

  it('is refused with another version, extra parts or a non-numeric expiry', () => {
    const t = makeSessionToken(AUTH, 0);
    const [, exp, mac] = t.split('.');
    // I sign each bad payload with the real key, so the mac is right and only
    // the version check or the expiry pattern can turn it away.
    const signed = (payload: string) => `${payload}.${realMac(AUTH, payload)}`;
    expect(sessionValid(AUTH, signed(`v1.${exp}`), 1)).toBe(true);
    expect(sessionValid(AUTH, signed(`v2.${exp}`), 1)).toBe(false);
    expect(sessionValid(AUTH, `${t}.extra`, 1)).toBe(false);
    expect(sessionValid(AUTH, `v1.${exp}.x.${mac}`, 1)).toBe(false);
    expect(sessionValid(AUTH, signed('v1.12ab'), 1)).toBe(false);
    expect(sessionValid(AUTH, signed('v1.-5'), 1)).toBe(false);
    expect(sessionValid(AUTH, signed('v1.1e99'), 1)).toBe(false);
    expect(sessionValid(AUTH, signed(`v1.${'9'.repeat(400)}`), 1)).toBe(false);
  });

  it('is refused if it is junk, empty or missing, and never throws', () => {
    for (const bad of ['junk', '', '..', 'v1..', 'é.é.é', 'v1.1.ééé']) {
      expect(sessionValid(AUTH, bad, 1)).toBe(false);
    }
    expect(sessionValid(AUTH, undefined, 1)).toBe(false);
    expect(sessionValid(AUTH, 42 as unknown as string, 1)).toBe(false);
  });

  it('is refused once SESSION_SECRET changes', () => {
    const t = makeSessionToken(AUTH, 0);
    expect(sessionValid({ ...AUTH, secret: 'x'.repeat(32) }, t, 1)).toBe(false);
  });

  it('is refused once APP_PASSPHRASE changes, so changing it signs us both out', () => {
    const t = makeSessionToken(AUTH, 0);
    expect(sessionValid({ ...AUTH, passphrase: 'one two three five' }, t, 1)).toBe(false);
  });

  it('survives a passphrase that only differs in case or spacing', () => {
    const t = makeSessionToken(AUTH, 0);
    expect(sessionValid({ ...AUTH, passphrase: ' One  two three FOUR' }, t, 1)).toBe(true);
  });
});
