import { getRedirectUrl, unstable_doesMiddlewareMatch } from 'next/experimental/testing/server';
import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { makeSessionToken, SESSION_COOKIE } from './server/passphrase';
import { config, proxy } from './proxy';

const AUTH = { passphrase: 'one two three four', secret: 's'.repeat(32) };

beforeEach(() => {
  vi.stubEnv('APP_PASSPHRASE', AUTH.passphrase);
  vi.stubEnv('SESSION_SECRET', AUTH.secret);
});

const request = (path: string, token?: string) =>
  new NextRequest(`https://food.example${path}`, token ? { headers: { cookie: `${SESSION_COOKIE}=${token}` } } : undefined);

const matches = (url: string, headers?: Record<string, string>) => unstable_doesMiddlewareMatch({ config, url, headers });

describe('proxy matcher', () => {
  it('runs on every page, including server action posts', () => {
    for (const url of ['/', '/week/1', '/week/1/swap/tue', '/settings', '/recipes', '/basket']) {
      expect(matches(url), url).toBe(true);
    }
    expect(matches('/week/1', { 'next-action': 'abc123' })).toBe(true);
  });

  it('skips sign-in, Next\'s own files, the manifest and the icons', () => {
    for (const url of [
      '/sign-in', '/sign-in.rsc', '/sign-in.segments/_tree.segment.rsc',
      '/manifest.webmanifest', '/favicon.ico',
      '/icon-192.png', '/icon-512.png', '/apple-touch-icon.png',
      '/_next/static/chunks/main.js', '/_next/image', '/_next/webpack-hmr',
    ]) {
      expect(matches(url), url).toBe(false);
    }
  });

  it('only skips those exact names, not anything that starts or ends like them', () => {
    for (const url of ['/sign-in-later', '/sign-in-later.rsc', '/sign-inxrsc', '/sign-in/x', '/week/1.png', '/manifest.webmanifest/x', '/icon-192.png/x']) {
      expect(matches(url), url).toBe(true);
    }
  });
});

describe('proxy', () => {
  it('sends anyone without a cookie to sign-in', () => {
    expect(getRedirectUrl(proxy(request('/week/1')))).toBe('https://food.example/sign-in');
  });

  it('lets a valid cookie through', () => {
    const res = proxy(request('/week/1', makeSessionToken(AUTH)));
    expect(getRedirectUrl(res)).toBeNull();
    expect(res.headers.get('x-middleware-next')).toBe('1');
  });

  it('sends a tampered or expired cookie to sign-in', () => {
    const good = makeSessionToken(AUTH);
    const tampered = good.slice(0, -2) + (good.endsWith('AA') ? 'BB' : 'AA');
    expect(getRedirectUrl(proxy(request('/', tampered)))).toBe('https://food.example/sign-in');
    const old = makeSessionToken(AUTH, Date.now() - 181 * 24 * 60 * 60 * 1000);
    expect(getRedirectUrl(proxy(request('/', old)))).toBe('https://food.example/sign-in');
  });

  // A cookie has to be sent here, or the proxy never reaches authConfig().
  it('never lets a cookie through when the secrets are misconfigured', () => {
    const token = makeSessionToken(AUTH);
    vi.stubEnv('SESSION_SECRET', 'short');
    expect(() => proxy(request('/', token))).toThrow('SESSION_SECRET');
  });

  it('still sends anyone without a cookie to sign-in when misconfigured', () => {
    vi.stubEnv('SESSION_SECRET', 'short');
    expect(getRedirectUrl(proxy(request('/')))).toBe('https://food.example/sign-in');
  });
});
