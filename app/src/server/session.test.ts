import { cpSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DATA_DIR } from '@/lib/plan/load-files';
import { makeSessionToken, SESSION_COOKIE, SESSION_DAYS, sessionValid } from './passphrase';

const SECRET = 's'.repeat(32);
const AUTH = { passphrase: 'one two three four', secret: SECRET };
let cookie: string | undefined;
let dir: string;
const set = vi.fn();
const del = vi.fn();

vi.mock('server-only', () => ({}));
vi.mock('next/headers', () => ({
  cookies: async () => ({
    get: (n: string) => (n === SESSION_COOKIE && cookie ? { value: cookie } : undefined),
    set: (...a: unknown[]) => set(...a),
    delete: (...a: unknown[]) => del(...a),
  }),
  headers: async () => new Headers(),
}));
vi.mock('next/cache', () => ({ revalidatePath: () => {} }));
vi.mock('next/navigation', () => ({ redirect: (to: string) => { throw new Error(`redirect ${to}`); } }));

beforeEach(() => {
  vi.resetModules();
  vi.stubEnv('APP_PASSPHRASE', 'one two three four');
  vi.stubEnv('SESSION_SECRET', SECRET);
  dir = mkdtempSync(join(tmpdir(), 'fd-sess-'));
  cpSync(DATA_DIR, dir, { recursive: true });
  vi.stubEnv('PLAN_DATA_DIR', dir);
  delete (globalThis as { __fileStore?: unknown }).__fileStore;
  cookie = undefined;
  set.mockReset();
  del.mockReset();
});

describe('session', () => {
  it('is signed in only with a valid cookie', async () => {
    const { isSignedIn } = await import('./session');
    expect(await isSignedIn()).toBe(false);
    cookie = 'v1.99999999999999.forged';
    expect(await isSignedIn()).toBe(false);
    cookie = makeSessionToken(AUTH);
    expect(await isSignedIn()).toBe(true);
  });

  it('an expired cookie is not signed in', async () => {
    const { isSignedIn } = await import('./session');
    cookie = makeSessionToken(AUTH, Date.now() - 181 * 24 * 60 * 60 * 1000);
    expect(await isSignedIn()).toBe(false);
  });

  it('a server action without a cookie changes nothing', async () => {
    const { swapDinnerAction } = await import('@/app/actions');
    const { listSwaps } = await import('./plan-store');
    const { diskStore } = await import('./files/disk');
    const f = new FormData();
    f.set('week', '1'); f.set('day', 'tue'); f.set('recipeId', 'ee_goulash');
    await expect(swapDinnerAction(f)).rejects.toThrow('Not signed in');
    expect(await listSwaps(diskStore(dir))).toEqual([]);
  });

  // I walk every export rather than list them, so a new action added
  // without the guard fails here.
  it('every action except sign-in and sign-out refuses without a cookie', async () => {
    const modules: [string, Record<string, unknown>, () => unknown][] = [
      ['actions', await import('@/app/actions'), () => new FormData()],
      ['recipe-actions', await import('@/app/recipe-actions'), () => ({})],
    ];
    let checked = 0;
    for (const [mod, exports, arg] of modules) {
      for (const [name, fn] of Object.entries(exports)) {
        if (name === 'signInAction' || name === 'signOutAction') continue;
        expect(fn, `${mod}.${name}`).toBeTypeOf('function');
        await expect((fn as (a: unknown) => Promise<unknown>)(arg()), `${mod}.${name}`).rejects.toThrow('Not signed in');
        checked++;
      }
    }
    expect(checked).toBeGreaterThanOrEqual(6);
  });
});

describe('sign-in action', () => {
  it('the wrong passphrase goes back to sign-in and sets no cookie', async () => {
    const { signInAction } = await import('@/app/actions');
    const f = new FormData();
    f.set('passphrase', 'one two three five');
    await expect(signInAction(f)).rejects.toThrow('redirect /sign-in?error=1');
    expect(set).not.toHaveBeenCalled();
  });

  it('the right passphrase sets a signed cookie and goes home', async () => {
    const { signInAction } = await import('@/app/actions');
    const f = new FormData();
    f.set('passphrase', 'One two three four ');
    await expect(signInAction(f)).rejects.toThrow(/^redirect \/$/);
    expect(set).toHaveBeenCalledTimes(1);
    const [name, value, opts] = set.mock.calls[0];
    expect(name).toBe(SESSION_COOKIE);
    expect(sessionValid(AUTH, value)).toBe(true);
    expect(opts).toMatchObject({ httpOnly: true, sameSite: 'lax', path: '/', maxAge: SESSION_DAYS * 24 * 60 * 60 });
  });

  it('signing out deletes the cookie', async () => {
    const { signOutAction } = await import('@/app/actions');
    await expect(signOutAction()).rejects.toThrow(/^redirect \/sign-in$/);
    expect(del).toHaveBeenCalledWith(SESSION_COOKIE);
  });
});
