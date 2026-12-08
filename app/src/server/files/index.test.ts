import { describe, expect, it } from 'vitest';
import { fileStoreFromEnv } from './index';
import { StorageUnavailable } from './types';

describe('fileStoreFromEnv', () => {
  it('uses the local data folder when there is no token and it is not Vercel', async () => {
    const s = fileStoreFromEnv({});
    expect(await s.read('rotation.json')).not.toBeNull();
  });

  it('refuses to run on Vercel without a token', () => {
    expect(() => fileStoreFromEnv({ VERCEL: '1' })).toThrow(StorageUnavailable);
  });

  it('needs the repo when there is a token', () => {
    expect(() => fileStoreFromEnv({ GITHUB_TOKEN: 'x' })).toThrow(/GITHUB_REPO/);
    expect(() => fileStoreFromEnv({ GITHUB_TOKEN: 'x', GITHUB_REPO: 'me/repo' })).not.toThrow();
  });
});
