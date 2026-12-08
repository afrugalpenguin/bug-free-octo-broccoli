import { cpSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DATA_DIR } from '@/lib/plan/load-files';
import type { Settings } from '@/lib/plan/slots';
import { errorCode, errorText, orBack, storeErrorMessage } from './action-errors';
import { diskStore } from './files/disk';
import { fileStoreFromEnv } from './files';
import { SaveConflict, StorageUnavailable } from './files/types';
import { Invalid, loadBasePlan, NotFound, restoreDinner, saveSwap } from './plan-store';
import { validateSettings } from './settings';

vi.mock('next/navigation', () => ({ redirect: (to: string) => { throw new Error(`redirect ${to}`); } }));

const GENERIC = 'Something went wrong. Try again.';
let dir: string | undefined;

afterEach(() => {
  if (dir) rmSync(dir, { recursive: true, force: true });
  dir = undefined;
});

function brokenSwapsStore(text = '{ not json') {
  dir = mkdtempSync(join(tmpdir(), 'fd-errs-'));
  cpSync(DATA_DIR, dir, { recursive: true });
  writeFileSync(join(dir, 'swaps.json'), text);
  return diskStore(dir);
}

describe('errorCode', () => {
  it('names a lost race and GitHub trouble', () => {
    expect(errorCode(new SaveConflict())).toBe('conflict');
    expect(errorCode(new StorageUnavailable('Could not reach GitHub.'))).toBe('storage');
    expect(errorCode(new StorageUnavailable('GitHub refused the token (401). It may have expired.'))).toBe('token');
  });

  it('tells a missing setting apart from GitHub being down', () => {
    const setupError = (env: Record<string, string>) => {
      try { fileStoreFromEnv(env); } catch (e) { return errorCode(e); }
      return 'no error';
    };
    expect(setupError({ VERCEL: '1' })).toBe('setup');
    expect(setupError({ GITHUB_TOKEN: 'x' })).toBe('setup');
  });

  it('gives every settings message its own code', async () => {
    const plan = await loadBasePlan(diskStore(DATA_DIR));
    const good: Settings = { delivery_day: 'fri', week_start_day: 'mon', anchor_date: '2026-01-02', current_cycle: 'auto' };
    const bad: Partial<Settings>[] = [
      { delivery_day: 'mon' }, { week_start_day: 'xyz' }, { anchor_date: '2026-02-31' }, { current_cycle: '3' },
    ];
    const codes = new Set<string>();
    for (const b of bad) {
      let caught: unknown;
      try { validateSettings(plan, { ...good, ...b }); } catch (e) { caught = e; }
      expect(caught).toBeInstanceOf(Invalid);
      const code = errorCode(caught)!;
      expect(code).not.toBe('invalid');
      codes.add(code);
    }
    expect(codes.size).toBe(4);
  });

  it('knows a broken swaps.json, which is a plain Error', async () => {
    const fs = brokenSwapsStore();
    await expect(restoreDinner(fs, '1', 'tue')).rejects.toSatisfy(e => errorCode(e) === 'swaps_file');
  });

  it('knows a swaps.json with one bad entry in it', async () => {
    const fs = brokenSwapsStore(JSON.stringify({ swaps: [{ week: '9', day: 'tue', recipeId: 'x', potPolicy: 'bank' }] }));
    await expect(restoreDinner(fs, '1', 'tue')).rejects.toSatisfy(e => errorCode(e) === 'swaps_file');
  });

  it('knows the swap messages that carry a user value without repeating it', async () => {
    const fs = diskStore(DATA_DIR);
    let caught: unknown;
    try { await saveSwap(fs, { week: '1', day: 'tue', recipeId: '<b>made up</b>', potPolicy: 'bank' }); } catch (e) { caught = e; }
    expect(caught).toBeInstanceOf(Invalid);
    expect(errorCode(caught)).toBe('no_recipe');
    caught = undefined;
    try { await saveSwap(fs, { week: '1', day: 'tue', recipeId: 'ee_meatball', potPolicy: 'bank' }); } catch (e) { caught = e; }
    expect(errorCode(caught)).toBe('alias');
    expect(errorCode(new Invalid('Bad week or day'))).toBe('bad_day');
  });

  it('falls back to a generic code for other bad input, and to none for anything else', () => {
    expect(errorCode(new Invalid('something new'))).toBe('invalid');
    expect(errorCode(new Error('boom'))).toBeNull();
    expect(errorCode(new NotFound('data/recipes.json is missing'))).toBeNull();
    expect(errorCode('a string')).toBeNull();
  });
});

describe('errorText', () => {
  it('maps every code errorCode gives to its own text', () => {
    for (const c of ['conflict', 'storage', 'token', 'setup', 'swaps_file', 'bad_day', 'no_recipe', 'alias', 'invalid',
      'delivery_day', 'week_start_day', 'anchor_date', 'current_cycle']) {
      const t = errorText(c);
      expect(t, c).toBeTruthy();
      expect(t, c).not.toBe(GENERIC);
    }
    expect(errorText('conflict')).toBe('Someone else just changed this, try again.');
  });

  it('never shows text from the link itself', () => {
    expect(errorText(undefined)).toBeNull();
    expect(errorText('Your account is locked, call 0800 000')).toBe(GENERIC);
    expect(errorText('constructor')).toBe(GENERIC);
    expect(errorText('__proto__')).toBe(GENERIC);
    expect(errorText(['conflict', 'storage'])).toBe(GENERIC);
  });
});

describe('orBack', () => {
  it('does nothing when the save works, and hands back its answer', async () => {
    await expect(orBack('/settings', async () => {})).resolves.toBeUndefined();
    await expect(orBack('/week/1', async () => 'restored')).resolves.toBe('restored');
  });

  it('goes back with a code for an error the user should see', async () => {
    await expect(orBack('/week/1', async () => { throw new SaveConflict(); }))
      .rejects.toThrow('redirect /week/1?error=conflict');
    await expect(orBack('/week/1/swap/tue?to=chilli', async () => { throw new StorageUnavailable('down'); }))
      .rejects.toThrow('redirect /week/1/swap/tue?to=chilli&error=storage');
    await expect(orBack('/week/1#tue', async () => { throw new SaveConflict(); }))
      .rejects.toThrow('redirect /week/1?error=conflict#tue');
  });

  it('goes back rather than crashing on a broken swaps.json', async () => {
    const fs = brokenSwapsStore();
    await expect(orBack('/week/1', () => restoreDinner(fs, '1', 'tue')))
      .rejects.toThrow('redirect /week/1?error=swaps_file');
  });

  it('lets anything else through to the error page', async () => {
    const boom = new Error('boom');
    await expect(orBack('/week/1', async () => { throw boom; })).rejects.toBe(boom);
  });
});

describe('storeErrorMessage', () => {
  it('passes the store message through for the editor', () => {
    expect(storeErrorMessage(new Invalid('There is already a recipe called x'))).toBe('There is already a recipe called x');
    expect(storeErrorMessage(new NotFound('No recipe called x'))).toBe('No recipe called x');
    expect(storeErrorMessage(new SaveConflict())).toBe('Someone else just changed this, try again.');
    expect(storeErrorMessage(new StorageUnavailable('Could not reach GitHub.'))).toBe('Could not reach GitHub.');
    expect(storeErrorMessage(new Error('boom'))).toBeNull();
  });
});
