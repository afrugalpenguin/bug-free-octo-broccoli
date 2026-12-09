import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { fileStoreFromEnv } from './index';
import { StorageUnavailable } from './types';

describe('fileStoreFromEnv', () => {
  it('uses the local data folder when there is no token and it is not Vercel', async () => {
    const s = fileStoreFromEnv({});
    expect(await s.read('rotation.json')).not.toBeNull();
  });

  it('uses PLAN_DATA_DIR when it is set', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'plan-data-'));
    try {
      writeFileSync(join(dir, 'swaps.json'), '{"from":"temp"}\n');
      const s = fileStoreFromEnv({ PLAN_DATA_DIR: dir });
      expect((await s.read('swaps.json'))?.text).toBe('{"from":"temp"}\n');
      expect(await s.read('rotation.json')).toBeNull();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('refuses to run on Vercel without a token', () => {
    expect(() => fileStoreFromEnv({ VERCEL: '1' })).toThrow(StorageUnavailable);
  });

  it('treats an empty or blank token on Vercel as no token', () => {
    expect(() => fileStoreFromEnv({ VERCEL: '1', GITHUB_TOKEN: '' })).toThrow(StorageUnavailable);
    expect(() => fileStoreFromEnv({ VERCEL: '1', GITHUB_TOKEN: '  \n' })).toThrow(StorageUnavailable);
  });

  it('runs on Vercel with a token and a repo', () => {
    expect(() => fileStoreFromEnv({ VERCEL: '1', GITHUB_TOKEN: 'x', GITHUB_REPO: 'me/repo' })).not.toThrow();
  });

  it('needs the repo when there is a token', () => {
    expect(() => fileStoreFromEnv({ GITHUB_TOKEN: 'x' })).toThrow(StorageUnavailable);
    expect(() => fileStoreFromEnv({ GITHUB_TOKEN: 'x' })).toThrow(/GITHUB_REPO/);
    expect(() => fileStoreFromEnv({ GITHUB_TOKEN: 'x', GITHUB_REPO: 'me/repo' })).not.toThrow();
  });

  it('never puts the token in an error', () => {
    const token = 'github_pat_SECRET_do_not_leak_1234';
    for (const env of [
      { GITHUB_TOKEN: token },
      { GITHUB_TOKEN: token, GITHUB_REPO: '../evil' },
      { GITHUB_TOKEN: token, GITHUB_REPO: 'me/repo', GITHUB_BRANCH: 'a..b' },
    ]) {
      let err: unknown;
      try { fileStoreFromEnv(env); } catch (e) { err = e; }
      expect(err).toBeInstanceOf(Error);
      expect(String((err as Error).message)).not.toContain(token);
      expect(String((err as Error).stack)).not.toContain(token);
    }
  });
});
