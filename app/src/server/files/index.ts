// One file store for the app. On Vercel it is GitHub; locally it is the
// data/ folder (or PLAN_DATA_DIR, which the e2e tests point at a copy).

import { join } from 'node:path';
import { diskStore } from './disk';
import { githubStore } from './github';
import { StorageUnavailable, type FileStore } from './types';

export * from './types';

type Env = Record<string, string | undefined>;

export function fileStoreFromEnv(env: Env = process.env): FileStore {
  // I trim the token so a blank one pasted into Vercel counts as not set,
  // rather than being sent to GitHub and failing later.
  const token = env.GITHUB_TOKEN?.trim();
  if (token) {
    if (!env.GITHUB_REPO) throw new StorageUnavailable('GITHUB_REPO is not set (owner/name).');
    return githubStore({ token, repo: env.GITHUB_REPO, branch: env.GITHUB_BRANCH || 'main' });
  }
  // A Vercel function's disk is read-only and thrown away, so saving there
  // would look like it worked and then vanish.
  if (env.VERCEL) throw new StorageUnavailable('GITHUB_TOKEN is not set.');
  return diskStore(env.PLAN_DATA_DIR ?? join(process.cwd(), '..', 'data'));
}

const g = globalThis as unknown as { __fileStore?: FileStore };
export const getFileStore = () => (g.__fileStore ??= fileStoreFromEnv());
