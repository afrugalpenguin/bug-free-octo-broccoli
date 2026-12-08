# Repo storage Implementation Plan

> **For the implementer:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Replace the household web app's database with the repo itself: the app reads and commits `data/*.json` through the GitHub API, signs in with one shared passphrase, and keeps basket ticks and settings on each phone.

**Architecture:** A small `FileStore` interface with two backends (GitHub contents API on Vercel, the local `data/` folder for dev and tests) sits under a new `plan-store.ts` that replaces the Drizzle `store.ts`. Writes are read-change-commit with the SHA that was read, retried up to 3 times on a conflict. Sign-in is a signed cookie set after a constant-time passphrase check, enforced by `src/proxy.ts` and again in every server action. A GitHub Action rebuilds `docs/` when `data/**` changes.

**Tech Stack:** Next.js 16 (App Router, `proxy.ts` not `middleware.ts`), TypeScript, Vitest, Playwright, Node `crypto`, GitHub REST contents API, GitHub Actions.

**Design:** `docs/plans/2026-12-07-repo-storage-design.md`. Read it first.

---

## Things to know before you start

- Work in `C:\Users\russell\Documents\git\bug-free-octo-broccoli-app` (a worktree on `feature/household-web-app`). Run app commands from `app/`.
- This is Next 16. Read `app/node_modules/next/dist/docs/` before using a Next API you are unsure of. Middleware is now `src/proxy.ts`, exporting `proxy`, and it runs on the Node runtime.
- Commit messages must pass the `commit-msg` hook: `type(scope): description`, scope required, subject <= 72 chars, no co-author trailers. Use scope `app` unless told otherwise. Never `--no-verify`.
- Code comments are written in the first person, as the repo owner ("I keep ...", "I chose ..."), matching the existing files.
- Data file facts that matter:
  - `recipes.json`, `rotation.json`, `scaffold.json` round-trip exactly through `JSON.stringify(x, null, 2) + '\n'`.
  - `foods.json` and `products.json` do **not**: they contain `0.0`, which `JSON.stringify` writes as `0`. So the app never re-serialises them. It only ever appends a new entry to `products.json` as text.
  - Every file has `_note` / `_comment` keys at the top. They must survive every write.
  - Working copies on Windows have CRLF; the repo stores LF.
- Keep every commit green: `npx tsc --noEmit` and `npm test` pass after each task. The old Drizzle store stays until Task 11, so the new code lands beside it first. The e2e suite is expected to break from Task 8 until Task 12 fixes it.
- Run tests with `npm test -- <file>` from `app/`.

---

### Task 1: File store interface and the local-disk backend

**Files:**
- Create: `app/src/server/files/types.ts`
- Create: `app/src/server/files/disk.ts`
- Test: `app/src/server/files/disk.test.ts`

**Step 1: Write the failing test**

```ts
// app/src/server/files/disk.test.ts
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { diskStore } from './disk';
import { Conflict } from './types';

let dir: string;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'fd-disk-')); });

describe('disk store', () => {
  it('reads a file as LF text with a sha, and null for a missing one', async () => {
    writeFileSync(join(dir, 'rotation.json'), '{\r\n  "a": 1\r\n}\r\n');
    const s = diskStore(dir);
    const r = await s.read('rotation.json');
    expect(r?.text).toBe('{\n  "a": 1\n}\n');
    expect(r?.sha).toMatch(/^[0-9a-f]{40}$/);
    expect(await s.read('swaps.json')).toBeNull();
  });

  it('writes with the sha it read, keeping CRLF if the file had it', async () => {
    writeFileSync(join(dir, 'rotation.json'), '{\r\n  "a": 1\r\n}\r\n');
    const s = diskStore(dir);
    const r = (await s.read('rotation.json'))!;
    await s.write('rotation.json', '{\n  "a": 2\n}\n', r.sha, 'msg');
    expect(readFileSync(join(dir, 'rotation.json'), 'utf8')).toBe('{\r\n  "a": 2\r\n}\r\n');
  });

  it('creates a missing file when the sha is null', async () => {
    const s = diskStore(dir);
    await s.write('swaps.json', '{}\n', null, 'msg');
    expect(readFileSync(join(dir, 'swaps.json'), 'utf8')).toBe('{}\n');
  });

  it('refuses a stale sha, or a null sha for a file that exists', async () => {
    writeFileSync(join(dir, 'rotation.json'), '{}\n');
    const s = diskStore(dir);
    await expect(s.write('rotation.json', '{}\n', 'f'.repeat(40), 'msg')).rejects.toThrow(Conflict);
    await expect(s.write('rotation.json', '{}\n', null, 'msg')).rejects.toThrow(Conflict);
  });

  it('refuses any file not on the list', async () => {
    const s = diskStore(dir);
    await expect(s.read('../secrets.json' as never)).rejects.toThrow(/Not a data file/);
    await expect(s.write('x.json' as never, '', null, 'm')).rejects.toThrow(/Not a data file/);
  });
});
```

**Step 2: Run it to make sure it fails**

Run: `npm test -- src/server/files/disk.test.ts`
Expected: FAIL, cannot resolve `./disk`.

**Step 3: Write the implementation**

```ts
// app/src/server/files/types.ts

// Where the plan lives. The app only ever touches these six files, and every
// backend checks the name against this list, so nothing the phone sends can
// become a path.
export const DATA_FILES = [
  'foods.json', 'products.json', 'recipes.json', 'rotation.json', 'scaffold.json', 'swaps.json',
] as const;
export type DataFile = (typeof DATA_FILES)[number];

export function assertDataFile(name: string): asserts name is DataFile {
  if (!(DATA_FILES as readonly string[]).includes(name)) throw new Error(`Not a data file: ${name}`);
}

export interface FileRead { text: string; sha: string }

export interface FileStore {
  // fresh skips any cache. Saves always read fresh.
  read(name: DataFile, opts?: { fresh?: boolean }): Promise<FileRead | null>;
  // sha is what was read, or null to create the file. Throws Conflict if the
  // file has moved on since.
  write(name: DataFile, text: string, sha: string | null, message: string): Promise<void>;
}

// The file changed between my read and my write.
export class Conflict extends Error {}

// I retried and it kept changing under me. The message is shown as is.
export class SaveConflict extends Error {
  constructor() { super('Someone else just changed this, try again.'); }
}

// GitHub is down, the token has expired, or it is not set up.
export class StorageUnavailable extends Error {}
```

```ts
// app/src/server/files/disk.ts

// The local backend, for `npm run dev` and the tests. It reads and writes a
// data folder directly, so I can run the app with no token and a test can
// never commit to the real repo. The sha is a hash of the LF text, which is
// all the conflict check needs.

import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { assertDataFile, Conflict, type DataFile, type FileStore } from './types';

const sha = (text: string) => createHash('sha1').update(text).digest('hex');

export function diskStore(dir: string): FileStore {
  const path = (name: DataFile) => { assertDataFile(name); return join(dir, name); };
  const raw = (name: DataFile) => (existsSync(path(name)) ? readFileSync(path(name), 'utf8') : null);

  return {
    async read(name) {
      const r = raw(name);
      if (r === null) return null;
      const text = r.replace(/\r\n/g, '\n');
      return { text, sha: sha(text) };
    },
    async write(name, text, expected, _message) {
      const r = raw(name);
      const current = r === null ? null : sha(r.replace(/\r\n/g, '\n'));
      if (current !== expected) throw new Conflict(`${name} changed`);
      // Windows checkouts have CRLF. I keep whatever the file already had so a
      // save doesn't show up as every line changed.
      const out = r !== null && r.includes('\r\n') ? text.replace(/\r?\n/g, '\r\n') : text;
      writeFileSync(path(name), out);
    },
  };
}
```

**Step 4: Run the tests**

Run: `npm test -- src/server/files/disk.test.ts`
Expected: 5 passed.

**Step 5: Commit**

```bash
git add src/server/files
git commit -m "feat(app): file store with a local-disk backend"
```

---

### Task 2: JSON helpers and the retrying save

**Files:**
- Create: `app/src/server/files/json.ts`
- Create: `app/src/server/files/update.ts`
- Test: `app/src/server/files/json.test.ts`
- Test: `app/src/server/files/update.test.ts`

**Step 1: Write the failing tests**

```ts
// app/src/server/files/json.test.ts
import { execSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { appendEntry, commitSubject, serialize } from './json';

const committed = (f: string) => execSync(`git show HEAD:data/${f}`, { encoding: 'utf8' });

describe('serialize', () => {
  it.each(['recipes.json', 'rotation.json', 'scaffold.json'])('round-trips %s byte for byte', f => {
    const text = committed(f);
    expect(serialize(JSON.parse(text))).toBe(text);
  });
});

describe('appendEntry', () => {
  it('adds an entry to products.json without touching a byte of the rest', () => {
    const text = committed('products.json');
    const out = appendEntry(text, 'oat_milk', { per_100g: { kcal: 46, protein: 1, carbs: 6.7, fat: 1.5, fibre: 0.8 } });
    const kept = text.replace(/\s*\}\s*$/, '');
    expect(out.startsWith(kept)).toBe(true);
    expect(JSON.parse(out)).toEqual({ ...JSON.parse(text), oat_milk: { per_100g: { kcal: 46, protein: 1, carbs: 6.7, fat: 1.5, fibre: 0.8 } } });
    expect(out.endsWith('\n}\n')).toBe(true);
  });

  it('works on an empty object', () => {
    expect(JSON.parse(appendEntry('{}\n', 'a', 1))).toEqual({ a: 1 });
  });

  it('refuses text that is not an object', () => {
    expect(() => appendEntry('[]\n', 'a', 1)).toThrow();
  });
});

describe('commitSubject', () => {
  it('keeps short subjects and cuts long ones to 72', () => {
    expect(commitSubject('feat(swaps): week 1 tue to chilli')).toBe('feat(swaps): week 1 tue to chilli');
    const long = commitSubject(`feat(recipes): add ${'x'.repeat(100)}`);
    expect(long.length).toBe(72);
    expect(long.endsWith('...')).toBe(true);
  });
});
```

```ts
// app/src/server/files/update.test.ts
import { describe, expect, it } from 'vitest';
import { updateFile } from './update';
import { Conflict, SaveConflict, type FileStore } from './types';

// A store whose writes fail with Conflict the first `conflicts` times.
function flaky(conflicts: number, text: string | null = '{}\n') {
  let current = text;
  let n = 0;
  const reads: boolean[] = [];
  const store: FileStore = {
    async read(_name, opts) { reads.push(!!opts?.fresh); return current === null ? null : { text: current, sha: `s${n}` }; },
    async write(_name, t) { if (n++ < conflicts) throw new Conflict('moved'); current = t; },
  };
  return { store, get text() { return current; }, reads };
}

describe('updateFile', () => {
  it('applies the change and writes it', async () => {
    const f = flaky(0);
    await updateFile(f.store, 'swaps.json', t => `${t}x`, 'msg');
    expect(f.text).toBe('{}\nx');
  });

  it('passes null for a missing file', async () => {
    const f = flaky(0, null);
    await updateFile(f.store, 'swaps.json', t => (t === null ? 'new' : 'old'), 'msg');
    expect(f.text).toBe('new');
  });

  it('re-reads and re-applies after a conflict, always reading fresh', async () => {
    const f = flaky(2);
    await updateFile(f.store, 'swaps.json', t => `${t}x`, 'msg');
    expect(f.text).toBe('{}\nx');
    expect(f.reads).toEqual([true, true, true]);
  });

  it('gives up after 3 tries', async () => {
    const f = flaky(3);
    await expect(updateFile(f.store, 'swaps.json', t => `${t}x`, 'msg')).rejects.toThrow(SaveConflict);
  });

  it('lets an error from the change through without retrying', async () => {
    const f = flaky(0);
    await expect(updateFile(f.store, 'swaps.json', () => { throw new Error('bad'); }, 'msg')).rejects.toThrow('bad');
    expect(f.reads).toHaveLength(1);
  });
});
```

**Step 2: Run them to make sure they fail**

Run: `npm test -- src/server/files`
Expected: FAIL, cannot resolve `./json` and `./update`.

**Step 3: Write the implementation**

```ts
// app/src/server/files/json.ts

// The data files are hand-edited and diffed, so writes have to look like the
// files already look: two-space indent and a trailing newline.
export const serialize = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`;

// foods.json and products.json write 0.0 where JSON.stringify would write 0,
// so I never re-serialise them. A new food is added as text before the final
// brace, and every existing byte stays as it was.
export function appendEntry(text: string, key: string, value: unknown): string {
  if (!/^\s*\{/.test(text)) throw new Error('Expected a JSON object');
  const body = text.replace(/\s*\}\s*$/, '');
  if (body === text) throw new Error('Expected a JSON object');
  const entry = JSON.stringify({ [key]: value }, null, 2).slice(2, -2);
  const comma = /\{\s*$/.test(body) ? '' : ',';
  const out = `${body}${comma}\n${entry}\n}\n`;
  JSON.parse(out); // never write a file I can't read back
  return out;
}

// Commits the app makes use the same subject rules as my commit-msg hook.
export const commitSubject = (s: string) => (s.length <= 72 ? s : `${s.slice(0, 69)}...`);
```

```ts
// app/src/server/files/update.ts

// Every save: read the file fresh, apply one change, and write it back with
// the sha I read. If one of us saved in between, the write is refused, so I
// read again and re-apply just this change. Three goes is plenty for two
// people.

import { Conflict, SaveConflict, type DataFile, type FileStore } from './types';
import { commitSubject } from './json';

const TRIES = 3;

export async function updateFile(
  store: FileStore, name: DataFile, change: (text: string | null) => string, message: string,
) {
  for (let i = 0; i < TRIES; i++) {
    const current = await store.read(name, { fresh: true });
    const next = change(current?.text ?? null);
    try {
      await store.write(name, next, current?.sha ?? null, commitSubject(message));
      return;
    } catch (e) {
      if (!(e instanceof Conflict)) throw e;
    }
  }
  throw new SaveConflict();
}
```

**Step 4: Run the tests**

Run: `npm test -- src/server/files`
Expected: all pass.

**Step 5: Commit**

```bash
git add src/server/files
git commit -m "feat(app): save data files with a retry on conflict"
```

---

### Task 3: The GitHub backend

**Files:**
- Create: `app/src/server/files/github.ts`
- Test: `app/src/server/files/github.test.ts`

Uses `GET /repos/{repo}/contents/{path}?ref={branch}` and `PUT /repos/{repo}/contents/{path}`. The contents API returns base64 content for files up to 1 MB. `recipes.json` is about 170 KB, so that is fine, but a bigger file must fail clearly.

**Step 1: Write the failing test**

```ts
// app/src/server/files/github.test.ts
import { describe, expect, it } from 'vitest';
import { githubStore } from './github';
import { Conflict, StorageUnavailable } from './types';

type Call = { method: string; url: string; body?: Record<string, string> };

// A fake GitHub. It refuses a PUT whose sha doesn't match.
function fakeGitHub(files: Record<string, string> = {}, opts: { status?: number } = {}) {
  const shas: Record<string, number> = Object.fromEntries(Object.keys(files).map(k => [k, 1]));
  const calls: Call[] = [];
  const fetch = async (url: string, init: RequestInit = {}) => {
    const method = init.method ?? 'GET';
    const body = init.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ method, url, body });
    if (opts.status) return new Response('nope', { status: opts.status });
    const path = new URL(url).pathname.split('/contents/')[1];
    if (method === 'GET') {
      if (!(path in files)) return new Response('{}', { status: 404 });
      return Response.json({ encoding: 'base64', content: Buffer.from(files[path]).toString('base64'), sha: `sha${shas[path]}` });
    }
    const expected = path in files ? `sha${shas[path]}` : undefined;
    if (body.sha !== expected) return new Response('{}', { status: expected ? 409 : 422 });
    files[path] = Buffer.from(body.content, 'base64').toString('utf8');
    shas[path] = (shas[path] ?? 0) + 1;
    return Response.json({}, { status: 200 });
  };
  return { fetch: fetch as typeof globalThis.fetch, calls, files };
}

const opts = (f: ReturnType<typeof fakeGitHub>, now = () => 0) =>
  ({ token: 't0k', repo: 'me/repo', branch: 'main', fetch: f.fetch, now });

describe('github store', () => {
  it('reads a file from the branch with the token', async () => {
    const f = fakeGitHub({ 'data/rotation.json': '{"a":1}\n' });
    const r = await githubStore(opts(f)).read('rotation.json');
    expect(r).toEqual({ text: '{"a":1}\n', sha: 'sha1' });
    expect(f.calls[0].url).toBe('https://api.github.com/repos/me/repo/contents/data/rotation.json?ref=main');
  });

  it('returns null for a missing file', async () => {
    expect(await githubStore(opts(fakeGitHub())).read('swaps.json')).toBeNull();
  });

  it('caches reads for 5 seconds unless asked for a fresh one', async () => {
    let t = 0;
    const f = fakeGitHub({ 'data/rotation.json': '{}' });
    const s = githubStore(opts(f, () => t));
    await s.read('rotation.json');
    await s.read('rotation.json');
    expect(f.calls).toHaveLength(1);
    await s.read('rotation.json', { fresh: true });
    expect(f.calls).toHaveLength(2);
    t = 6000;
    await s.read('rotation.json');
    expect(f.calls).toHaveLength(3);
  });

  it('commits with the sha, message and branch, and drops the cache', async () => {
    const f = fakeGitHub({ 'data/swaps.json': '{}' });
    const s = githubStore(opts(f));
    const r = (await s.read('swaps.json'))!;
    await s.write('swaps.json', '{"x":1}', r.sha, 'feat(swaps): test');
    const put = f.calls.find(c => c.method === 'PUT')!;
    expect(put.body).toMatchObject({ message: 'feat(swaps): test', branch: 'main', sha: 'sha1' });
    expect((await s.read('swaps.json'))!.text).toBe('{"x":1}');
  });

  it('turns a stale or missing sha into a Conflict', async () => {
    const f = fakeGitHub({ 'data/swaps.json': '{}' });
    const s = githubStore(opts(f));
    await expect(s.write('swaps.json', '{}', 'old', 'm')).rejects.toThrow(Conflict);
    await expect(s.write('swaps.json', '{}', null, 'm')).rejects.toThrow(Conflict);
  });

  it('says plainly when GitHub refuses or is down', async () => {
    await expect(githubStore(opts(fakeGitHub({}, { status: 401 }))).read('rotation.json')).rejects.toThrow(StorageUnavailable);
    await expect(githubStore(opts(fakeGitHub({}, { status: 503 }))).read('rotation.json')).rejects.toThrow(StorageUnavailable);
  });

  it('refuses a bad repo name and any file not on the list', async () => {
    expect(() => githubStore({ ...opts(fakeGitHub()), repo: '../evil' })).toThrow();
    await expect(githubStore(opts(fakeGitHub())).read('../x' as never)).rejects.toThrow(/Not a data file/);
  });
});
```

**Step 2: Run it to make sure it fails**

Run: `npm test -- src/server/files/github.test.ts`
Expected: FAIL, cannot resolve `./github`.

**Step 3: Write the implementation**

```ts
// app/src/server/files/github.ts

// The backend on Vercel. It reads and commits data/*.json on one branch
// through GitHub's contents API, using a fine-grained token that can only
// touch this repo's contents.

import { assertDataFile, Conflict, StorageUnavailable, type DataFile, type FileRead, type FileStore } from './types';

const CACHE_MS = 5000;
const API = 'https://api.github.com';

export interface GitHubOptions {
  token: string;
  repo: string; // owner/name
  branch: string;
  dir?: string;
  fetch?: typeof globalThis.fetch;
  now?: () => number;
}

export function githubStore(o: GitHubOptions): FileStore {
  if (!/^[\w.-]+\/[\w.-]+$/.test(o.repo) || o.repo.includes('..')) throw new Error(`Not a repo name: ${o.repo}`);
  if (!/^[\w./-]+$/.test(o.branch) || o.branch.includes('..')) throw new Error(`Not a branch name: ${o.branch}`);
  const dir = o.dir ?? 'data';
  const doFetch = o.fetch ?? globalThis.fetch;
  const now = o.now ?? Date.now;
  const cache = new Map<DataFile, { at: number; value: FileRead | null }>();

  const url = (name: DataFile) => `${API}/repos/${o.repo}/contents/${dir}/${name}`;
  const headers = {
    Authorization: `Bearer ${o.token}`,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
  };
  const unavailable = (status: number) =>
    new StorageUnavailable(status === 401 || status === 403
      ? `GitHub refused the token (${status}). It may have expired.`
      : `GitHub did not answer properly (${status}).`);

  return {
    async read(name, opts) {
      assertDataFile(name);
      const hit = cache.get(name);
      if (!opts?.fresh && hit && now() - hit.at < CACHE_MS) return hit.value;
      let res: Response;
      try {
        res = await doFetch(`${url(name)}?ref=${encodeURIComponent(o.branch)}`, { headers, cache: 'no-store' });
      } catch {
        throw new StorageUnavailable('Could not reach GitHub.');
      }
      let value: FileRead | null;
      if (res.status === 404) value = null;
      else if (!res.ok) throw unavailable(res.status);
      else {
        const j = await res.json() as { encoding?: string; content?: string; sha: string };
        if (j.encoding !== 'base64' || typeof j.content !== 'string') {
          throw new StorageUnavailable(`${name} is too big for the contents API (over 1 MB).`);
        }
        value = { text: Buffer.from(j.content, 'base64').toString('utf8'), sha: j.sha };
      }
      cache.set(name, { at: now(), value });
      return value;
    },

    async write(name, text, sha, message) {
      assertDataFile(name);
      const body: Record<string, string> = {
        message, branch: o.branch, content: Buffer.from(text, 'utf8').toString('base64'),
      };
      if (sha) body.sha = sha;
      let res: Response;
      try {
        res = await doFetch(url(name), { method: 'PUT', headers, body: JSON.stringify(body) });
      } catch {
        throw new StorageUnavailable('Could not reach GitHub.');
      }
      cache.delete(name);
      // 409: the sha is stale. 422: no sha given for a file that now exists.
      if (res.status === 409 || res.status === 422) throw new Conflict(`${name} changed`);
      if (!res.ok) throw unavailable(res.status);
    },
  };
}
```

**Step 4: Run the tests**

Run: `npm test -- src/server/files/github.test.ts`
Expected: all pass.

**Step 5: Commit**

```bash
git add src/server/files
git commit -m "feat(app): commit data files through the GitHub API"
```

---

### Task 4: Picking the backend

**Files:**
- Create: `app/src/server/files/index.ts`
- Test: `app/src/server/files/index.test.ts`

**Step 1: Write the failing test**

```ts
// app/src/server/files/index.test.ts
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
```

**Step 2: Run it to make sure it fails**

Run: `npm test -- src/server/files/index.test.ts`
Expected: FAIL, cannot resolve `./index`.

**Step 3: Write the implementation**

```ts
// app/src/server/files/index.ts

// One file store for the app. On Vercel it is GitHub; locally it is the
// data/ folder (or PLAN_DATA_DIR, which the e2e tests point at a copy).

import { join } from 'node:path';
import { diskStore } from './disk';
import { githubStore } from './github';
import { StorageUnavailable, type FileStore } from './types';

export * from './types';

type Env = Record<string, string | undefined>;

export function fileStoreFromEnv(env: Env = process.env): FileStore {
  if (env.GITHUB_TOKEN) {
    if (!env.GITHUB_REPO) throw new Error('GITHUB_REPO is not set (owner/name)');
    return githubStore({ token: env.GITHUB_TOKEN, repo: env.GITHUB_REPO, branch: env.GITHUB_BRANCH || 'main' });
  }
  // A Vercel function's disk is read-only and thrown away, so saving there
  // would look like it worked and then vanish.
  if (env.VERCEL) throw new StorageUnavailable('GITHUB_TOKEN is not set.');
  return diskStore(env.PLAN_DATA_DIR ?? join(process.cwd(), '..', 'data'));
}

const g = globalThis as unknown as { __fileStore?: FileStore };
export const getFileStore = () => (g.__fileStore ??= fileStoreFromEnv());
```

**Step 4: Run the tests**

Run: `npm test -- src/server/files`
Expected: all pass.

**Step 5: Commit**

```bash
git add src/server/files
git commit -m "feat(app): pick GitHub or the local data folder from env"
```

---

### Task 5: The plan store (plan, swaps, recipes, foods)

**Files:**
- Modify: `app/src/lib/plan/load-files.ts` (split parsing from reading)
- Modify: `app/src/lib/plan/swaps.ts:16-21` (add optional `at`)
- Create: `app/src/server/plan-store.ts`
- Test: `app/src/server/plan-store.test.ts`

`swaps.json` looks like this. It doesn't exist until the first swap.

```json
{
  "_note": "Dinner swaps made in the app. Each one replaces a rota dinner until it is put back. The app writes this file; edit it by hand only if you must.",
  "swaps": [
    { "week": "1", "day": "tue", "recipeId": "ee_goulash", "potPolicy": "bank", "at": "2026-12-07" }
  ]
}
```

I keep `at` (the date of the swap) because the week page already shows "Swapped 7 Dec". It is the only change from the design's entry shape; Task 14 notes it in the design doc.

**Step 1: Write the failing test**

```ts
// app/src/server/plan-store.test.ts
import { cpSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { DATA_DIR, loadPlanFromFiles } from '@/lib/plan/load-files';
import { diskStore } from './files/disk';
import type { FileStore } from './files/types';
import {
  Invalid, listSwaps, loadBasePlan, loadPlan, NotFound, restoreDinner, saveFood, saveRecipe, saveSwap,
} from './plan-store';

const files = loadPlanFromFiles();
let dir: string;
let fs: FileStore;
const raw = (f: string) => readFileSync(join(dir, f), 'utf8').replace(/\r\n/g, '\n');

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'fd-plan-'));
  cpSync(DATA_DIR, dir, { recursive: true });
  fs = diskStore(dir);
});

describe('loading', () => {
  it('reads exactly the plan the files hold', async () => {
    expect(await loadBasePlan(fs)).toEqual(files);
  });

  it('has no swaps before swaps.json exists', async () => {
    expect(await listSwaps(fs)).toEqual([]);
  });
});

describe('swaps', () => {
  it('saves, replaces and restores a swap', async () => {
    await saveSwap(fs, { week: '1', day: 'tue', recipeId: 'ee_goulash', potPolicy: 'bank' });
    await saveSwap(fs, { week: '1', day: 'tue', recipeId: 'ee_chicken_orzo', potPolicy: 'bank' });
    const swaps = await listSwaps(fs);
    expect(swaps).toHaveLength(1);
    expect(swaps[0]).toMatchObject({ recipeId: 'ee_chicken_orzo' });
    expect(swaps[0].at).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    const { plan } = await loadPlan(fs);
    expect(plan.rotation.weeks['1'].dinners.tue).toBe('ee_chicken_orzo');
    expect(plan.recipes.chilli.splits).toEqual({ wed: 4, freezer: 8 });

    await restoreDinner(fs, '1', 'tue');
    expect(await listSwaps(fs)).toHaveLength(0);
  });

  it('keeps the note and sorts swaps by week then day', async () => {
    await saveSwap(fs, { week: '2', day: 'mon', recipeId: 'ee_goulash', potPolicy: 'bank' });
    await saveSwap(fs, { week: '1', day: 'wed', recipeId: 'ee_goulash', potPolicy: 'shrink' });
    const doc = JSON.parse(raw('swaps.json'));
    expect(doc._note).toMatch(/Dinner swaps/);
    expect(doc.swaps.map((s: { week: string; day: string }) => `${s.week}${s.day}`)).toEqual(['1wed', '2mon']);
  });

  it('treats swapping back to the default as a restore', async () => {
    await saveSwap(fs, { week: '2', day: 'mon', recipeId: 'ee_goulash', potPolicy: 'bank' });
    await saveSwap(fs, { week: '2', day: 'mon', recipeId: files.rotation.weeks['2'].dinners.mon, potPolicy: 'bank' });
    expect(await listSwaps(fs)).toHaveLength(0);
  });

  it('refuses a recipe the plan does not have', async () => {
    await expect(saveSwap(fs, { week: '1', day: 'tue', recipeId: 'nope', potPolicy: 'bank' })).rejects.toThrow(Invalid);
  });

  it('skips junk entries in a hand-edited swaps.json', async () => {
    await saveSwap(fs, { week: '1', day: 'tue', recipeId: 'ee_goulash', potPolicy: 'bank' });
    const doc = JSON.parse(raw('swaps.json'));
    doc.swaps.push({ week: '9', day: 'tue', recipeId: 'x', potPolicy: 'bank' }, 'nonsense');
    const r = (await fs.read('swaps.json'))!;
    await fs.write('swaps.json', JSON.stringify(doc), r.sha, 'm');
    expect(await listSwaps(fs)).toHaveLength(1);
  });
});

describe('recipes', () => {
  it('adds a new recipe and keeps the rest of recipes.json as it was', async () => {
    const before = raw('recipes.json');
    await saveRecipe(fs, 'my_soup', { name: 'Soup', serves: 4, ingredients: [] }, true);
    const after = raw('recipes.json');
    expect(JSON.parse(after).my_soup).toEqual({ name: 'Soup', serves: 4, ingredients: [] });
    expect(after.startsWith(before.replace(/\n\}\n$/, ''))).toBe(true);
  });

  it('refuses a clashing new id, and editing one that does not exist', async () => {
    await expect(saveRecipe(fs, 'chilli', { name: 'x', serves: 1, ingredients: [] }, true)).rejects.toThrow(Invalid);
    await expect(saveRecipe(fs, 'nope', { name: 'x', serves: 1, ingredients: [] }, false)).rejects.toThrow(NotFound);
  });

  it('edits an existing recipe in place', async () => {
    const r = { ...files.recipes.chilli, notes: 'More cumin' };
    await saveRecipe(fs, 'chilli', r, false);
    expect((await loadBasePlan(fs)).recipes.chilli.notes).toBe('More cumin');
  });
});

describe('foods', () => {
  it('appends a label food to products.json and leaves the rest alone', async () => {
    const before = raw('products.json');
    const food = { per_100g: { kcal: 46, protein: 1, carbs: 6.7, fat: 1.5, fibre: 0.8 }, source: 'label', label_name: 'Oat milk' };
    await saveFood(fs, 'oat_milk', food);
    expect(raw('products.json').startsWith(before.replace(/\s*\}\s*$/, ''))).toBe(true);
    expect((await loadBasePlan(fs)).foods.oat_milk).toEqual(food);
  });

  it('refuses a key already in either file', async () => {
    const food = { per_100g: { kcal: 1, protein: 0, carbs: 0, fat: 0, fibre: 0 } };
    await expect(saveFood(fs, Object.keys(files.foods)[0], food)).rejects.toThrow(Invalid);
  });
});
```

If the `Recipe` or `Food` types need more fields than the literals above give, add `as Recipe` / `as Food` casts rather than changing the types.

**Step 2: Run it to make sure it fails**

Run: `npm test -- src/server/plan-store.test.ts`
Expected: FAIL, cannot resolve `./plan-store`.

**Step 3: Write the implementation**

`app/src/lib/plan/load-files.ts` becomes:

```ts
// Turns the data/*.json files into a Plan. The app reads them through the
// file store (see src/server/files); the tests read them straight off disk.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Food, Plan, Recipe, Rotation, Scaffold } from './types';

// Scripts and tests run from app/, so the repo's data/ is one level up.
export const DATA_DIR = process.env.PLAN_DATA_DIR ?? join(process.cwd(), '..', 'data');

const read = (dir: string, name: string) => JSON.parse(readFileSync(join(dir, name), 'utf8'));
const dropNotes = <T>(o: Record<string, T>) =>
  Object.fromEntries(Object.entries(o).filter(([k]) => !k.startsWith('_'))) as Record<string, T>;

export interface PlanDocs { foods: unknown; products: unknown; recipes: unknown; rotation: unknown; scaffold: unknown }

// foods.json wins over products.json if a key is in both, as in calc.mjs.
export function planFromDocs(d: PlanDocs): Plan {
  return {
    foods: dropNotes<Food>({ ...(d.products as Record<string, Food>), ...(d.foods as Record<string, Food>) }),
    recipes: dropNotes<Recipe>(d.recipes as Record<string, Recipe>),
    rotation: d.rotation as Rotation,
    scaffold: d.scaffold as Scaffold,
  };
}

export function loadPlanFromFiles(dir = DATA_DIR): Plan {
  return planFromDocs({
    foods: read(dir, 'foods.json'), products: read(dir, 'products.json'), recipes: read(dir, 'recipes.json'),
    rotation: read(dir, 'rotation.json'), scaffold: read(dir, 'scaffold.json'),
  });
}
```

In `app/src/lib/plan/swaps.ts`, add the optional date to `Swap`:

```ts
export interface Swap {
  week: string;
  day: Day;
  recipeId: string;
  potPolicy: PotPolicy;
  at?: string; // YYYY-MM-DD, when it was made
}
```

```ts
// app/src/server/plan-store.ts

// Every read and write of the plan goes through here. The plan is the
// data/*.json files in the repo, so a save is a commit (on Vercel) or a file
// write (locally). Nothing here takes a path from the caller: each function
// knows which file it touches.

import { planFromDocs } from '@/lib/plan/load-files';
import { applySwaps, DAYS, validateSwap, type Swap } from '@/lib/plan/swaps';
import { WEEKS, type Food, type Plan, type Recipe } from '@/lib/plan/types';
import { appendEntry, serialize } from './files/json';
import type { DataFile, FileStore } from './files/types';
import { updateFile } from './files/update';

export class NotFound extends Error {}
export class Invalid extends Error {}

async function readJson(fs: FileStore, name: DataFile) {
  const r = await fs.read(name);
  if (!r) throw new NotFound(`data/${name} is missing`);
  return JSON.parse(r.text) as unknown;
}

// ------------------------------------------------------------------ plan

export async function loadBasePlan(fs: FileStore): Promise<Plan> {
  const [foods, products, recipes, rotation, scaffold] = await Promise.all(
    (['foods.json', 'products.json', 'recipes.json', 'rotation.json', 'scaffold.json'] as const).map(n => readJson(fs, n)));
  return planFromDocs({ foods, products, recipes, rotation, scaffold });
}

// The plan every view runs on: the rota with its swaps applied. A swap whose
// recipe has since gone is skipped rather than breaking every page.
export async function loadPlan(fs: FileStore) {
  const [base, swaps] = await Promise.all([loadBasePlan(fs), listSwaps(fs)]);
  const usable = swaps.filter(s => base.recipes[s.recipeId] && !base.recipes[s.recipeId].alias);
  return { base, swaps: usable, plan: applySwaps(base, usable) };
}

// ----------------------------------------------------------------- swaps

const SWAPS_NOTE = 'Dinner swaps made in the app. Each one replaces a rota dinner until it is put back. The app writes this file; edit it by hand only if you must.';

interface SwapsDoc { _note: string; swaps: Swap[] }

const isSwap = (s: unknown): s is Swap => {
  const x = s as Swap;
  return !!x && typeof x === 'object'
    && (WEEKS as readonly string[]).includes(x.week) && DAYS.includes(x.day)
    && typeof x.recipeId === 'string' && (x.potPolicy === 'bank' || x.potPolicy === 'shrink');
};

function parseSwaps(text: string | null): SwapsDoc {
  if (text === null) return { _note: SWAPS_NOTE, swaps: [] };
  const doc = JSON.parse(text) as Partial<SwapsDoc>;
  return { ...doc, _note: doc._note ?? SWAPS_NOTE, swaps: (Array.isArray(doc.swaps) ? doc.swaps : []).filter(isSwap) };
}

// Sorted so the file diffs cleanly whatever order we swapped in.
const order = (s: Swap) => Number(s.week) * 10 + DAYS.indexOf(s.day);
const sorted = (swaps: Swap[]) => [...swaps].sort((a, b) => order(a) - order(b));
const today = () => new Date().toISOString().slice(0, 10);

export async function listSwaps(fs: FileStore): Promise<Swap[]> {
  return parseSwaps((await fs.read('swaps.json'))?.text ?? null).swaps;
}

export async function saveSwap(fs: FileStore, swap: Swap) {
  const base = await loadBasePlan(fs);
  try { validateSwap(base, swap); } catch (e) { throw new Invalid((e as Error).message); }
  if (base.rotation.weeks[swap.week].dinners[swap.day] === swap.recipeId) {
    // Swapping a night back to its own default is a restore.
    return restoreDinner(fs, swap.week, swap.day);
  }
  const entry: Swap = { week: swap.week, day: swap.day, recipeId: swap.recipeId, potPolicy: swap.potPolicy, at: today() };
  await updateFile(fs, 'swaps.json', text => {
    const doc = parseSwaps(text);
    doc.swaps = sorted([...doc.swaps.filter(s => !(s.week === swap.week && s.day === swap.day)), entry]);
    return serialize(doc);
  }, `feat(swaps): week ${swap.week} ${swap.day} to ${swap.recipeId}`);
}

export async function restoreDinner(fs: FileStore, week: string, day: string) {
  await updateFile(fs, 'swaps.json', text => {
    const doc = parseSwaps(text);
    doc.swaps = doc.swaps.filter(s => !(s.week === week && s.day === day));
    return serialize(doc);
  }, `feat(swaps): put week ${week} ${day} back to the rota`);
}

// --------------------------------------------------------------- recipes

export async function saveRecipe(fs: FileStore, id: string, data: Recipe, isNew: boolean) {
  await updateFile(fs, 'recipes.json', text => {
    if (text === null) throw new NotFound('data/recipes.json is missing');
    const all = JSON.parse(text) as Record<string, unknown>;
    if (isNew && id in all) throw new Invalid(`There is already a recipe called ${id}`);
    if (!isNew && !(id in all)) throw new NotFound(`No recipe called ${id}`);
    all[id] = data;
    return serialize(all);
  }, `feat(recipes): ${isNew ? 'add' : 'edit'} ${data.name}`);
}

// A food off a packet label goes in products.json, appended as text (see
// appendEntry for why).
export async function saveFood(fs: FileStore, key: string, data: Food) {
  const foods = JSON.parse((await fs.read('foods.json'))?.text ?? '{}') as Record<string, unknown>;
  if (key in foods) throw new Invalid(`There is already a food called ${key}`);
  await updateFile(fs, 'products.json', text => {
    if (text === null) throw new NotFound('data/products.json is missing');
    if (key in (JSON.parse(text) as object)) throw new Invalid(`There is already a food called ${key}`);
    return appendEntry(text, key, data);
  }, `feat(foods): add ${data.label_name ?? key}`);
}
```

Check `WEEKS` is exported from `@/lib/plan/types` (`context.ts` imports it from there). If `Food` has no `label_name`, use `key` in the message.

**Step 4: Run the tests**

Run: `npm test -- src/server/plan-store.test.ts src/lib`
Expected: all pass. Then `npx tsc --noEmit`: clean.

**Step 5: Commit**

```bash
git add src/lib/plan/load-files.ts src/lib/plan/swaps.ts src/server/plan-store.ts src/server/plan-store.test.ts
git commit -m "feat(app): plan store that reads and commits data/*.json"
```

---

### Task 6: Settings from a cookie

**Files:**
- Create: `app/src/server/settings.ts`
- Test: `app/src/server/settings.test.ts`

**Step 1: Write the failing test**

```ts
// app/src/server/settings.test.ts
import { describe, expect, it } from 'vitest';
import { loadPlanFromFiles } from '@/lib/plan/load-files';
import { defaultSettings } from '@/lib/plan/slots';
import { Invalid } from './plan-store';
import { settingsFromCookie, validateSettings } from './settings';

const plan = loadPlanFromFiles();
const d = defaultSettings(plan);

describe('settingsFromCookie', () => {
  it('falls back to the scaffold defaults with no cookie or a broken one', () => {
    expect(settingsFromCookie(plan, undefined)).toEqual(d);
    expect(settingsFromCookie(plan, '{not json')).toEqual(d);
  });

  it('takes each good field and ignores each bad one', () => {
    const s = settingsFromCookie(plan, JSON.stringify({ delivery_day: 'thu', week_start_day: 'someday', anchor_date: '2026-09-04', current_cycle: '7' }));
    expect(s).toEqual({ ...d, delivery_day: 'thu', anchor_date: '2026-09-04' });
  });
});

describe('validateSettings', () => {
  it('refuses each kind of nonsense', () => {
    expect(() => validateSettings(plan, { ...d, delivery_day: 'mon' })).toThrow(Invalid);
    expect(() => validateSettings(plan, { ...d, current_cycle: '3' })).toThrow(Invalid);
    expect(() => validateSettings(plan, { ...d, anchor_date: '2026-13-45' })).toThrow(Invalid);
    expect(() => validateSettings(plan, { ...d, week_start_day: 'someday' })).toThrow(Invalid);
    expect(() => validateSettings(plan, d)).not.toThrow();
  });
});
```

**Step 2: Run it to make sure it fails**

Run: `npm test -- src/server/settings.test.ts`
Expected: FAIL, cannot resolve `./settings`.

**Step 3: Write the implementation**

```ts
// app/src/server/settings.ts

// Settings live in a cookie on each phone, the way the Pages planner keeps
// them in localStorage. With one shared passphrase the app can't tell us
// apart, so there is nothing to hang shared settings on, and nothing here is
// worth a commit.

import { defaultSettings, WEEKDAY_IDS, type Settings } from '@/lib/plan/slots';
import type { Plan } from '@/lib/plan/types';
import { Invalid } from './plan-store';

export const SETTINGS_COOKIE = 'fd-settings';
export const SETTINGS_MAX_AGE = 60 * 60 * 24 * 400;

const DATE = /^\d{4}-\d{2}-\d{2}$/;

// One check per field, so a bad field in the cookie only costs that field.
const checks = (plan: Plan): Record<keyof Settings, [(v: string) => boolean, string]> => ({
  delivery_day: [v => plan.scaffold.defaults.delivery_days_allowed.includes(v), 'Delivery day must be Thursday, Friday or Saturday'],
  current_cycle: [v => ['auto', '1', '2'].includes(v), 'Cycle must be auto, 1 or 2'],
  week_start_day: [v => (WEEKDAY_IDS as readonly string[]).includes(v), 'Not a weekday'],
  anchor_date: [v => DATE.test(v) && !Number.isNaN(Date.parse(v)), 'Not a date'],
});

export function validateSettings(plan: Plan, s: Settings) {
  for (const [k, [ok, msg]] of Object.entries(checks(plan))) {
    if (!ok(s[k as keyof Settings])) throw new Invalid(msg);
  }
}

export function settingsFromCookie(plan: Plan, raw: string | undefined): Settings {
  const out = defaultSettings(plan);
  let parsed: Record<string, unknown> = {};
  try { parsed = raw ? JSON.parse(raw) : {}; } catch { /* a broken cookie means defaults */ }
  for (const [k, [ok]] of Object.entries(checks(plan))) {
    const v = parsed[k];
    if (typeof v === 'string' && ok(v)) out[k as keyof Settings] = v;
  }
  return out;
}
```

**Step 4: Run the tests**

Run: `npm test -- src/server/settings.test.ts`
Expected: all pass.

**Step 5: Commit**

```bash
git add src/server/settings.ts src/server/settings.test.ts
git commit -m "feat(app): read and check settings from a cookie"
```

---

### Task 7: Passphrase and session cookie (pure functions)

**Files:**
- Create: `app/src/server/passphrase.ts`
- Test: `app/src/server/passphrase.test.ts`

**Step 1: Write the failing test**

```ts
// app/src/server/passphrase.test.ts
import { describe, expect, it } from 'vitest';
import { authConfig, makeSessionToken, passphraseMatches, SESSION_DAYS, sessionValid } from './passphrase';

const SECRET = 's'.repeat(32);
const DAY = 24 * 60 * 60 * 1000;

describe('authConfig', () => {
  it('needs a passphrase of at least 4 words and a 32-character secret', () => {
    expect(() => authConfig({ APP_PASSPHRASE: 'too short pass', SESSION_SECRET: SECRET })).toThrow(/4 words/);
    expect(() => authConfig({ APP_PASSPHRASE: 'one two three four', SESSION_SECRET: 'short' })).toThrow(/32/);
    expect(() => authConfig({})).toThrow();
    expect(authConfig({ APP_PASSPHRASE: 'one two three four', SESSION_SECRET: SECRET }).secret).toBe(SECRET);
  });
});

describe('passphraseMatches', () => {
  it('matches, ignoring case and extra spaces a phone keyboard adds', () => {
    expect(passphraseMatches('One two  three four ', 'one two three four')).toBe(true);
  });
  it('does not match anything else', () => {
    expect(passphraseMatches('one two three five', 'one two three four')).toBe(false);
    expect(passphraseMatches('', 'one two three four')).toBe(false);
  });
});

describe('session token', () => {
  it('is valid until it expires', () => {
    const t = makeSessionToken(SECRET, 0);
    expect(sessionValid(SECRET, t, 1)).toBe(true);
    expect(sessionValid(SECRET, t, SESSION_DAYS * DAY + 1)).toBe(false);
  });

  it('is refused if tampered with or signed with another secret', () => {
    const t = makeSessionToken(SECRET, 0);
    const [v, exp, mac] = t.split('.');
    expect(sessionValid(SECRET, `${v}.${Number(exp) + DAY * 1000}.${mac}`, 1)).toBe(false);
    expect(sessionValid('x'.repeat(32), t, 1)).toBe(false);
    expect(sessionValid(SECRET, 'junk', 1)).toBe(false);
    expect(sessionValid(SECRET, '', 1)).toBe(false);
  });
});
```

**Step 2: Run it to make sure it fails**

Run: `npm test -- src/server/passphrase.test.ts`
Expected: FAIL, cannot resolve `./passphrase`.

**Step 3: Write the implementation**

```ts
// app/src/server/passphrase.ts

// Sign-in is one passphrase we both know. Get it right and the app sets a
// cookie it signed itself, so there is nothing to store anywhere. Changing
// APP_PASSPHRASE or SESSION_SECRET signs us both out.
//
// Without a database I can't count failed attempts across Vercel's
// functions, so I lean on a long passphrase (at least 4 words, checked here)
// and a fixed one-second wait on every attempt (in the sign-in action).

import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

export const SESSION_COOKIE = 'fd-session';
export const SESSION_DAYS = 180;
const DAY_MS = 24 * 60 * 60 * 1000;

type Env = Record<string, string | undefined>;

export function authConfig(env: Env = process.env) {
  const passphrase = (env.APP_PASSPHRASE ?? '').trim();
  const secret = env.SESSION_SECRET ?? '';
  if (passphrase.split(/\s+/).filter(Boolean).length < 4) {
    throw new Error('APP_PASSPHRASE must be at least 4 words');
  }
  if (secret.length < 32) throw new Error('SESSION_SECRET must be at least 32 characters');
  return { passphrase, secret };
}

// Phone keyboards capitalise the first word and add a trailing space, so I
// compare lower-cased words with single spaces.
const normalise = (s: string) => s.trim().toLowerCase().split(/\s+/).join(' ');
const digest = (s: string) => createHash('sha256').update(s).digest();

export function passphraseMatches(input: string, expected: string) {
  // Hashing first makes both sides the same length, which timingSafeEqual needs.
  return timingSafeEqual(digest(normalise(input)), digest(normalise(expected)));
}

const mac = (secret: string, payload: string) => createHmac('sha256', secret).update(payload).digest('base64url');

export function makeSessionToken(secret: string, now = Date.now()) {
  const payload = `v1.${now + SESSION_DAYS * DAY_MS}`;
  return `${payload}.${mac(secret, payload)}`;
}

export function sessionValid(secret: string, token: string, now = Date.now()) {
  const parts = token.split('.');
  if (parts.length !== 3 || parts[0] !== 'v1' || !/^\d+$/.test(parts[1])) return false;
  const want = Buffer.from(mac(secret, `${parts[0]}.${parts[1]}`));
  const got = Buffer.from(parts[2]);
  if (want.length !== got.length || !timingSafeEqual(want, got)) return false;
  return Number(parts[1]) > now;
}
```

**Step 4: Run the tests**

Run: `npm test -- src/server/passphrase.test.ts`
Expected: all pass.

**Step 5: Commit**

```bash
git add src/server/passphrase.ts src/server/passphrase.test.ts
git commit -m "feat(app): passphrase check and signed session cookie"
```

---

### Task 8: Basket ticks on each phone

**Files:**
- Create: `app/src/lib/ticks.ts`
- Test: `app/src/lib/ticks.test.ts`
- Create: `app/src/components/useTicks.ts`
- Create: `app/src/components/BasketProgress.tsx`
- Modify: `app/src/components/BasketItem.tsx`
- Modify: `app/src/app/(app)/week/[week]/basket/page.tsx`
- Modify: `app/src/app/actions.ts` (remove `tickAction`, `clearTicksAction`, `weekCycle`)

**Step 1: Write the failing test**

```ts
// app/src/lib/ticks.test.ts
import { describe, expect, it } from 'vitest';
import { parseTicks, ticksKey, toggleTick } from './ticks';

describe('ticks', () => {
  it('has one key per week and cycle', () => {
    expect(ticksKey('2', 1)).toBe('fd-ticks:2:1');
  });

  it('parses what it wrote, and nothing from junk', () => {
    expect([...parseTicks(JSON.stringify(['egg', 'pepper']))]).toEqual(['egg', 'pepper']);
    expect(parseTicks(null).size).toBe(0);
    expect(parseTicks('{oops').size).toBe(0);
    expect(parseTicks('"egg"').size).toBe(0);
  });

  it('toggles a food on and off', () => {
    const on = toggleTick(null, 'egg');
    expect([...parseTicks(on)]).toEqual(['egg']);
    expect([...parseTicks(toggleTick(on, 'egg'))]).toEqual([]);
  });
});
```

**Step 2: Run it to make sure it fails**

Run: `npm test -- src/lib/ticks.test.ts`
Expected: FAIL, cannot resolve `./ticks`.

**Step 3: Write the implementation**

```ts
// app/src/lib/ticks.ts

// Basket ticks live in the phone's localStorage, one list per week and cycle.
// They are quick taps in a shop, often with no signal, so they never leave
// the phone.

export const ticksKey = (week: string, cycle: number) => `fd-ticks:${week}:${cycle}`;

export function parseTicks(raw: string | null): Set<string> {
  try {
    const v = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
  } catch {
    return new Set();
  }
}

export function toggleTick(raw: string | null, food: string): string {
  const s = parseTicks(raw);
  if (s.has(food)) s.delete(food); else s.add(food);
  return JSON.stringify([...s]);
}
```

```ts
// app/src/components/useTicks.ts
'use client';

import { useMemo, useSyncExternalStore } from 'react';
import { parseTicks, ticksKey, toggleTick } from '@/lib/ticks';

// Every BasketItem and the progress line read the same localStorage key, so a
// change fires an event they all listen for. The server renders no ticks.
const EVENT = 'fd-ticks';

const storage = () => { try { return window.localStorage; } catch { return null; } };

function subscribe(cb: () => void) {
  window.addEventListener(EVENT, cb);
  window.addEventListener('storage', cb);
  return () => { window.removeEventListener(EVENT, cb); window.removeEventListener('storage', cb); };
}

export function useTicks(week: string, cycle: number) {
  const key = ticksKey(week, cycle);
  const raw = useSyncExternalStore(subscribe, () => storage()?.getItem(key) ?? null, () => null);
  const ticks = useMemo(() => parseTicks(raw), [raw]);
  const save = (next: string | null) => {
    const s = storage();
    if (!s) return;
    if (next === null) s.removeItem(key); else s.setItem(key, next);
    window.dispatchEvent(new Event(EVENT));
  };
  return {
    ticks,
    toggle: (food: string) => save(toggleTick(storage()?.getItem(key) ?? null, food)),
    clear: () => save(null),
  };
}
```

`BasketItem.tsx` becomes (the tick character is written as `'\u2713'` here; keep whatever the file uses now):

```tsx
'use client';

import { useTicks } from './useTicks';

// A tick is saved on this phone straight away, so it works with no signal.
export function BasketItem({ week, cycle, food, qty, label, note, uses }: {
  week: string; cycle: number; food: string; qty: string; label: string;
  note: string | null; uses: string[];
}) {
  const { ticks, toggle } = useTicks(week, cycle);
  const on = ticks.has(food);
  return (
    <li className={`basket-item${on ? ' done' : ''}`}>
      <div className="tick-row">
        <button type="button" className="tick" aria-pressed={on} aria-label={`${on ? 'Untick' : 'Tick'} ${label}`}
          onClick={() => toggle(food)}>{on ? '\u2713' : ''}</button>
        <span className="qty">{qty}</span> <span className="food">{label}</span>
      </div>
      {note && <p className="stock-note">{note}</p>}
      <div className="uses">{uses.map((u, i) => <div key={i}>{u}</div>)}</div>
    </li>
  );
}
```

The tick button and text used to sit in a `<form>`. Check `globals.css` for `.basket-item form` rules and point them at `.basket-item .tick-row` so the layout doesn't change.

```tsx
// app/src/components/BasketProgress.tsx
'use client';

import { useTicks } from './useTicks';

export function BasketProgress({ week, cycle, foods }: { week: string; cycle: number; foods: string[] }) {
  const { ticks, clear } = useTicks(week, cycle);
  const done = foods.filter(f => ticks.has(f)).length;
  return (
    <div className="row" style={{ justifyContent: 'space-between', marginBottom: '.8rem' }}>
      <span className="muted small">{done} of {foods.length} ticked on this phone</span>
      {done > 0 && (
        <button type="button" className="btn quiet small"
          onClick={() => { if (window.confirm(`Clear every tick for week ${week}, cycle ${cycle} on this phone?`)) clear(); }}>
          Clear ticks
        </button>
      )}
    </div>
  );
}
```

In `basket/page.tsx`: remove the `clearTicksAction`, `ConfirmButton` and `listTicks` imports and the `ticks`, `total` and `done` lines; take only `plan` and `cycle` from `pageContext()`; replace the progress `<div className="row" ...>...</div>` block with:

```tsx
<BasketProgress week={week} cycle={cycle} foods={aisles.flatMap(a => a.rows.map(r => r.food))} />
```

and drop the `ticked={...}` prop from `<BasketItem>`.

In `actions.ts`: delete `weekCycle`, `tickAction` and `clearTicksAction`, and the `clearTicks` / `setTick` imports.

**Step 4: Check it**

Run: `npm test` and `npx tsc --noEmit` and `npm run lint`
Expected: all pass, clean. (`store.ts` still exports `listTicks` and the rest; it goes in Task 11.)

**Step 5: Commit**

```bash
git add -A src
git commit -m "feat(app): keep basket ticks on each phone"
```

---

### Task 9: Switch pages and actions to the plan store and the settings cookie

**Files:**
- Modify: `app/src/server/context.ts`
- Modify: `app/src/app/actions.ts`
- Modify: `app/src/app/recipe-actions.ts`
- Modify: `app/src/app/(app)/settings/page.tsx`
- Modify: `app/src/app/(app)/week/[week]/page.tsx:43`
- Modify: `app/src/app/(app)/week/[week]/swap/[day]/page.tsx` (show `?error=`)
- Create: `app/src/app/(app)/error.tsx`

Sign-in is still Better Auth after this task. `requireMember` / `memberOrThrow` stay as the auth check, but nothing uses `householdId` any more.

**Step 1: `context.ts`**

```ts
// What every page needs: the plan with its swaps applied, this phone's
// settings, and where today falls in the rota.

import 'server-only';
import { cookies } from 'next/headers';
import { cache } from 'react';
import { activeCycle, localDate, todaySlot } from '@/lib/plan/slots';
import { WEEKS, type Cycle } from '@/lib/plan/types';
import { getFileStore } from './files';
import { loadPlan } from './plan-store';
import { requireMember } from './session';
import { SETTINGS_COOKIE, settingsFromCookie } from './settings';

export const pageContext = cache(async () => {
  const member = await requireMember();
  const { base, plan, swaps } = await loadPlan(getFileStore());
  const settings = settingsFromCookie(plan, (await cookies()).get(SETTINGS_COOKIE)?.value);
  const today = localDate(new Date());
  return {
    member, base, plan, swaps, settings, today,
    todaySlot: todaySlot(plan, settings, today),
    cycle: activeCycle(plan, settings, today),
  };
});
```

Keep `PageContext`, `parseWeek` and `parseCycle` as they are.

**Step 2: `actions.ts`**

Swap and restore call the plan store, and a lost race, GitHub trouble or a bad input comes back as a message instead of an error screen:

```ts
// A save that loses a race three times, GitHub being down, or a bad input
// goes back to the page with a message instead of an error screen.
async function orBack(path: string, f: () => Promise<void>) {
  try {
    await f();
  } catch (e) {
    if (e instanceof SaveConflict || e instanceof StorageUnavailable || e instanceof Invalid) {
      redirect(`${path}?error=${encodeURIComponent(e.message)}`);
    }
    throw e;
  }
}

export async function swapDinnerAction(f: FormData) {
  await memberOrThrow();
  const { week, day } = weekAndDay(f);
  const policy: PotPolicy = str(f, 'potPolicy') === 'shrink' ? 'shrink' : 'bank';
  await orBack(`/week/${week}/swap/${day}`, () =>
    saveSwap(getFileStore(), { week, day, recipeId: str(f, 'recipeId'), potPolicy: policy }));
  revalidatePath('/', 'layout');
  redirect(`/week/${week}?swapped=${day}#${day}`);
}

export async function restoreDinnerAction(f: FormData) {
  await memberOrThrow();
  const { week, day } = weekAndDay(f);
  await orBack(`/week/${week}`, () => restoreDinner(getFileStore(), week, day));
  revalidatePath('/', 'layout');
  redirect(`/week/${week}#${day}`);
}

export async function saveSettingsAction(f: FormData) {
  await memberOrThrow();
  const plan = await loadBasePlan(getFileStore());
  const s: Settings = {
    delivery_day: str(f, 'delivery_day'),
    week_start_day: str(f, 'week_start_day'),
    anchor_date: str(f, 'anchor_date'),
    current_cycle: str(f, 'current_cycle'),
  };
  try { validateSettings(plan, s); } catch (e) {
    if (e instanceof Invalid) redirect(`/settings?error=${encodeURIComponent(e.message)}`);
    throw e;
  }
  (await cookies()).set(SETTINGS_COOKIE, JSON.stringify(s), {
    httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', path: '/', maxAge: SETTINGS_MAX_AGE,
  });
  revalidatePath('/', 'layout');
  redirect('/settings?saved=1');
}
```

Imports: `cookies` from `next/headers` (already imported for `headers`); `getFileStore`, `SaveConflict`, `StorageUnavailable` from `@/server/files`; `Invalid`, `loadBasePlan`, `restoreDinner`, `saveSwap` from `@/server/plan-store`; `SETTINGS_COOKIE`, `SETTINGS_MAX_AGE`, `validateSettings` from `@/server/settings`; `type Settings` from `@/lib/plan/slots`. Remove `getDb` and the `@/server/store` import. Leave the three sign-in actions alone until Task 10.

**Step 3: `recipe-actions.ts`**

- Replace `const db = getDb(); const plan = await loadBasePlan(db, m.householdId);` with `const plan = await loadBasePlan(getFileStore());` in both actions.
- Replace `(await getRecipeRow(db, m.householdId, id))!.data as Recipe` with `plan.recipes[id]`.
- Save with `saveRecipe(getFileStore(), id, data, isNew)`. Widen the existing `catch` so `Invalid`, `NotFound`, `SaveConflict` and `StorageUnavailable` all return `{ error: e.message }` (the form keeps what was typed).
- In `addFoodAction`, `await saveFood(getFileStore(), key, {...})` inside the same kind of `try`, returning `{ error: e.message }`.
- `const m = await memberOrThrow();` becomes `await memberOrThrow();`.
- Import from `@/server/plan-store` and `@/server/files`; remove `getDb` and `@/server/store`.

**Step 4: Pages**

- `settings/page.tsx`: the saved message becomes `Saved on this phone.`; merge the two fieldsets into one with the legend `This phone`; read `error` from `searchParams` and show it as `<p className="error">{error}</p>`. Leave the "Signed in as" block alone until Task 10.
- `week/[week]/page.tsx:43`: `{swap?.at ? ` Swapped ${new Date(`${swap.at}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}.` : ''}`
- `swap/[day]/page.tsx`: read `error` from `searchParams` and show `<p className="callout warn">{error}</p>` above the preview.
- `week/[week]/page.tsx`: also read `error` from `searchParams` (from a failed restore) and show it the same way.

**Step 5: `(app)/error.tsx`**

Next hides server error messages in production, and the only thing a page load depends on now is GitHub, so this says that:

```tsx
'use client';

export default function Error({ reset }: { error: Error; reset: () => void }) {
  return (
    <section className="block">
      <h1>Couldn&apos;t load the plan</h1>
      <p>The plan is kept on GitHub, and the app couldn&apos;t read it just now. Try again in a minute.</p>
      <p className="small muted">If it keeps happening, the GitHub token on Vercel may have expired (see the README).</p>
      <button className="btn" onClick={reset}>Try again</button>
    </section>
  );
}
```

**Step 6: Check it**

Run: `npm test`, `npx tsc --noEmit`, `npm run lint`
Expected: all pass. Then `npm run dev`, sign in the old way, swap a dinner and check `../data/swaps.json` appears with the swap; put it back. **Afterwards delete `../data/swaps.json` and run `git checkout -- ../data`** so no test data is left in the working copy. Check with `git status ../data`.

**Step 7: Commit**

```bash
git add -A src
git commit -m "feat(app): read and save the plan through the file store"
```

---

### Task 10: Passphrase sign-in replaces Better Auth

**Files:**
- Modify: `app/src/server/session.ts` (rewrite)
- Create: `app/src/server/session.test.ts`
- Create: `app/src/proxy.ts`
- Modify: `app/src/app/sign-in/page.tsx` (rewrite)
- Modify: `app/src/app/actions.ts` (sign-in and sign-out actions)
- Modify: `app/src/server/context.ts` (drop `member`)
- Modify: `app/src/app/(app)/settings/page.tsx` (sign-out block)
- Modify: `app/src/app/recipe-actions.ts` (`memberOrThrow` becomes `signedInOrThrow`)

**Step 1: Write the failing test**

```ts
// app/src/server/session.test.ts
import { cpSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DATA_DIR } from '@/lib/plan/load-files';
import { makeSessionToken, SESSION_COOKIE } from './passphrase';

const SECRET = 's'.repeat(32);
const AUTH = { passphrase: 'one two three four', secret: SECRET };
let cookie: string | undefined;
let dir: string;

vi.mock('server-only', () => ({}));
vi.mock('next/headers', () => ({
  cookies: async () => ({ get: (n: string) => (n === SESSION_COOKIE && cookie ? { value: cookie } : undefined), set: () => {} }),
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
});
```

React's `cache` only memoises inside a React request; outside one it calls through, which is what these tests need. If it doesn't, mock `react`'s `cache` as `(f) => f`.

**Step 2: Run it to make sure it fails**

Run: `npm test -- src/server/session.test.ts`
Expected: FAIL (`isSignedIn` is not exported).

**Step 3: Write the implementation**

```ts
// app/src/server/session.ts

// Are you signed in? Every page and every server action asks. The answer is
// a cookie I signed when the passphrase was right; see passphrase.ts.

import 'server-only';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { cache } from 'react';
import { authConfig, SESSION_COOKIE, sessionValid } from './passphrase';

export const isSignedIn = cache(async () => {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  return !!token && sessionValid(authConfig(), token);
});

// For pages: send anyone not signed in to the sign-in page.
export async function requireSignedIn() {
  if (!(await isSignedIn())) redirect('/sign-in');
}

// For server actions: throw rather than redirect, so a forged POST gets
// nothing back. The proxy checks first, but I don't rely on it alone.
export async function signedInOrThrow() {
  if (!(await isSignedIn())) throw new Error('Not signed in');
}
```

```ts
// app/src/proxy.ts

// Sends anyone without a valid session cookie to /sign-in before a page
// renders. Server actions check the cookie again themselves.

import { NextResponse, type NextRequest } from 'next/server';
import { authConfig, SESSION_COOKIE, sessionValid } from './server/passphrase';

export function proxy(req: NextRequest) {
  const token = req.cookies.get(SESSION_COOKIE)?.value;
  if (token && sessionValid(authConfig(), token)) return NextResponse.next();
  return NextResponse.redirect(new URL('/sign-in', req.url));
}

export const config = {
  // Everything except sign-in, Next's own files, the manifest and the icons.
  matcher: ['/((?!sign-in|_next/static|_next/image|favicon.ico|manifest.webmanifest|.*\\.png$).*)'],
};
```

Check the manifest URL (`src/app/manifest.ts` serves `/manifest.webmanifest`) and the icon files in `public/` against the matcher, and read `node_modules/next/dist/docs/01-app/03-api-reference/03-file-conventions/proxy.md` on matchers.

In `actions.ts`, replace the three sign-in and sign-out actions with these two, and change every `memberOrThrow()` to `signedInOrThrow()`:

```ts
export async function signInAction(f: FormData) {
  // Every attempt waits a second, right or wrong, to slow down guessing.
  await new Promise(r => setTimeout(r, 1000));
  const auth = authConfig();
  if (!passphraseMatches(str(f, 'passphrase'), auth.passphrase)) redirect('/sign-in?error=1');
  (await cookies()).set(SESSION_COOKIE, makeSessionToken(auth), {
    httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', path: '/',
    maxAge: SESSION_DAYS * 24 * 60 * 60,
  });
  redirect('/');
}

export async function signOutAction() {
  (await cookies()).delete(SESSION_COOKIE);
  redirect('/sign-in');
}
```

Drop the `headers` import and `getAuth` / `googleEnabled`.

`sign-in/page.tsx`:

```tsx
import { redirect } from 'next/navigation';
import { signInAction } from '@/app/actions';
import { isSignedIn } from '@/server/session';

export const dynamic = 'force-dynamic';

export default async function SignIn({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  if (await isSignedIn()) redirect('/');
  const { error } = await searchParams;
  return (
    <main style={{ maxWidth: 420, paddingTop: '3rem' }}>
      <h1>Food Diary</h1>
      <p className="lede">Our dinner rota, basket and Saturday cook-through.</p>
      <form action={signInAction} className="stack block">
        <label className="field">Passphrase
          <input type="password" name="passphrase" required autoComplete="current-password" autoCapitalize="none" />
        </label>
        {error && <p className="error">That&apos;s not it. Try again.</p>}
        <button className="btn">Sign in</button>
      </form>
    </main>
  );
}
```

`context.ts`: replace `const member = await requireMember();` with `await requireSignedIn();` and drop `member` from the returned object.

`settings/page.tsx`: drop `member` from the `pageContext()` destructure and replace the "Signed in as" paragraph with nothing, keeping the sign-out form.

`recipe-actions.ts`: `memberOrThrow()` becomes `signedInOrThrow()`.

**Step 4: Check it**

Run: `npm test`, `npx tsc --noEmit`, `npm run lint`
Expected: all pass. `grep -rn "memberOrThrow\|requireMember\|getAuth\|householdId" src` finds only `src/server/auth.ts`, `src/server/store*.ts`, `src/db/` and `src/app/api/auth/` (all deleted next).

**Step 5: Commit**

```bash
git add -A src
git commit -m "feat(app): sign in with a shared passphrase"
```

---

### Task 11: Remove the database

**Files:**
- Delete: `app/src/db/`, `app/drizzle/`, `app/drizzle.config.ts`, `app/scripts/db.ts`, `app/src/server/auth.ts`, `app/src/server/store.ts`, `app/src/server/store.test.ts`, `app/src/app/api/auth/`
- Modify: `app/package.json`

**Step 1: Delete and uninstall**

```bash
git rm -r src/db drizzle drizzle.config.ts scripts/db.ts src/server/auth.ts src/server/store.ts src/server/store.test.ts "src/app/api/auth"
npm uninstall @electric-sql/pglite @neondatabase/serverless better-auth drizzle-orm drizzle-kit
```

Remove the `db:generate`, `db:migrate` and `db:seed` scripts from `package.json`. If nothing else uses `tsx` (`grep -rn "tsx " package.json e2e`), uninstall it too.

**Step 2: Check nothing still points at them**

Run: `grep -rn "drizzle\|better-auth\|pglite\|neon\|@/db\|DATABASE_URL\|server/store'" src *.ts *.mjs`
Expected: no matches. (`e2e/` and `playwright.config.ts` are fixed in Task 12.)

**Step 3: Check it**

Run: `npm test`, `npx tsc --noEmit`, `npm run lint`, `npm run build`
Expected: all pass, and the build makes no network calls (no GitHub token set, not on Vercel). If `tsc` trips over `playwright.config.ts` or `e2e/`, do the config part of Task 12 Step 1 now.

**Step 4: Commit**

```bash
git add -A .
git commit -m "chore(app): remove the database, Drizzle and Better Auth"
```

---

### Task 12: End-to-end tests on a copy of data/

**Files:**
- Modify: `app/playwright.config.ts`
- Modify: `app/e2e/reset.mjs`
- Modify: `app/e2e/helpers.ts`
- Modify: `app/e2e/flow.spec.ts`
- Modify: `app/e2e/recipes.spec.ts` (sign-in calls only)

**Step 1: Config and reset**

`playwright.config.ts`: keep `E2E_DIR`; drop `LINK_FILE`; add `export const E2E_DATA = join(E2E_DIR, 'data');` and `export const PASSPHRASE = 'correct horse battery staple';`. The server command becomes `node e2e/reset.mjs && npx next dev -p ${PORT}`, with env:

```ts
env: {
  PLAN_DATA_DIR: E2E_DATA,
  APP_PASSPHRASE: PASSPHRASE,
  SESSION_SECRET: 'e2e-only-secret-e2e-only-secret-e2e-only',
  GITHUB_TOKEN: '',
},
```

`e2e/reset.mjs`:

```js
// Gives every run a fresh copy of data/, so the tests' swaps and recipes
// land in the copy and never in the real files. It runs as part of the
// webServer command because Playwright starts the server before its global
// setup.
import { cpSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';

const dir = process.env.PLAN_DATA_DIR;
rmSync(dirname(dir), { recursive: true, force: true });
cpSync(join(process.cwd(), '..', 'data'), dir, { recursive: true });
```

**Step 2: Helpers**

```ts
import type { Page } from '@playwright/test';
import { PASSPHRASE } from '../playwright.config';

export async function signIn(page: Page, passphrase = PASSPHRASE) {
  await page.goto('/sign-in');
  await page.getByLabel('Passphrase').fill(passphrase);
  await page.getByRole('button', { name: 'Sign in' }).click();
}
```

**Step 3: Tests**

In both spec files, `signIn(page, 'her@example.com')` becomes `signIn(page)` (and the same for `her` / `him`). Replace the stranger test, the ticks test and the settings test in `flow.spec.ts`:

```ts
test('a wrong passphrase is not let in', async ({ page }) => {
  await page.goto('/week/1');
  await expect(page).toHaveURL(/sign-in/);
  await signIn(page, 'wrong horse battery staple');
  await expect(page.getByText("That's not it")).toBeVisible();
  await page.goto('/week/1');
  await expect(page).toHaveURL(/sign-in/);
});

test('basket ticks stay on the phone that ticked them', async ({ browser }) => {
  const her = await browser.newPage();
  await signIn(her);
  await her.goto('/week/2/basket?cycle=1');
  const first = her.locator('.basket-item').first();
  await first.getByRole('button', { name: /^Tick / }).click();
  await expect(first).toHaveClass(/done/);
  await her.reload();
  await expect(her.locator('.basket-item').first()).toHaveClass(/done/);
  await her.screenshot({ path: 'e2e/shots/basket.png' });

  const him = await browser.newPage();
  await signIn(him);
  await him.goto('/week/2/basket?cycle=1');
  await expect(him.locator('.basket-item.done')).toHaveCount(0);

  her.on('dialog', d => d.accept());
  await her.getByRole('button', { name: 'Clear ticks' }).click();
  await expect(her.locator('.basket-item.done')).toHaveCount(0);
});

test('settings are kept on each phone', async ({ browser }) => {
  const her = await browser.newPage();
  await signIn(her);
  await her.goto('/settings');
  await her.getByLabel('Delivery day', { exact: true }).selectOption('thu');
  await her.getByRole('button', { name: 'Save' }).click();
  await expect(her.getByText('Saved on this phone.')).toBeVisible();
  await her.reload();
  await expect(her.getByLabel('Delivery day', { exact: true })).toHaveValue('thu');

  const him = await browser.newPage();
  await signIn(him);
  await him.goto('/settings');
  await expect(him.getByLabel('Delivery day', { exact: true })).toHaveValue('fri');
});
```

`browser.newPage()` gives each page its own context, so `her` and `him` are two separate phones.

In the swap test, after "Swap it in", check the swap landed in the copy:

```ts
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { E2E_DATA } from '../playwright.config';
// ...
expect(JSON.parse(readFileSync(join(E2E_DATA, 'swaps.json'), 'utf8')).swaps).toHaveLength(1);
```

**Step 4: Run them**

Run: `npm run e2e`
Expected: every test passes. If one fails, debug it (superpowers:systematic-debugging); don't weaken the assertion. Then check `git status ../data` is clean.

**Step 5: Commit**

```bash
git add e2e playwright.config.ts
git commit -m "test(app): e2e on a copy of data/ with the passphrase"
```

---

### Task 13: Rebuild Pages when data changes

**Files:**
- Create: `.github/workflows/rebuild-pages.yml` (repo root, not `app/`)

**Step 1: Write the workflow**

```yaml
# When the app (or anyone) changes data/ on main, rebuild the Pages planner
# so it doesn't fall behind. It only triggers on data/ and only commits
# docs/, so it can't set itself off. Pushes made with GITHUB_TOKEN don't
# start workflows anyway.
name: Rebuild Pages

on:
  push:
    branches: [main]
    paths: ['data/**']

permissions:
  contents: write

concurrency:
  group: rebuild-pages
  cancel-in-progress: false

jobs:
  rebuild:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 24
      - run: node tools/build.mjs
      - name: Commit docs/ if it changed
        run: |
          if git diff --quiet -- docs; then
            echo "docs/ unchanged"
            exit 0
          fi
          git config user.name "github-actions[bot]"
          git config user.email "41898341+github-actions[bot]@users.noreply.github.com"
          git add docs
          git commit -m "build(docs): rebuild after data change"
          # The app may have committed again while this ran.
          git pull --rebase origin main
          git push
```

**Step 2: Check the build runs from a clean checkout**

Run from the repo root: `node tools/build.mjs && git status --short docs`
Expected: it runs with no npm install (it only imports `node:` modules and `./calc.mjs`), and `docs/index.html` shows as modified (its footer has a timestamp). Then `git checkout -- docs`.

**Step 3: Commit**

```bash
git add .github/workflows/rebuild-pages.yml
git commit -m "ci(pages): rebuild docs/ when data/ changes on main"
```

---

### Task 14: README, design doc and PR

**Files:**
- Modify: `app/README.md`
- Modify: `docs/plans/2026-12-07-repo-storage-design.md` (the `at` field)
- Modify: `docs/plans/2026-11-29-household-web-app-design.md` ("Still open")

**Step 1: README**

- "Running it locally": `npm install && npm run dev`. No database. Set `APP_PASSPHRASE` and `SESSION_SECRET` in `app/.env.local`. The app reads and writes `../data/`, so a swap made locally shows up in `git status`; if you didn't mean to keep it, delete `../data/swaps.json` and run `git checkout -- ../data`.
- "Tests": `npm test`; `npm run e2e` runs on a fresh copy of `data/` in `.data/e2e`.
- Replace "Deploying (Vercel + Neon)" with "Deploying (Vercel)":
  1. Make a fine-grained GitHub token: this repo only, Contents read and write, with an expiry date. Put a reminder in the calendar to renew it.
  2. Vercel project with root `app/`. Env vars: `APP_PASSPHRASE` (4+ random words), `SESSION_SECRET` (`openssl rand -base64 48`), `GITHUB_TOKEN`, `GITHUB_REPO` (`afrugalpenguin/bug-free-octo-broccoli`), `GITHUB_BRANCH` (`main`).
  3. Changing the passphrase or the secret signs both phones out.
- "How it fits together": `src/server/files/` (the file store and its two backends), `plan-store.ts`, `settings.ts`, `passphrase.ts` / `session.ts`, `src/proxy.ts`. The app commits to `main`, so local branches that touch `data/` may need a rebase.

**Step 2: Design docs**

- Repo storage design, decision 2: entries are `{week, day, recipeId, potPolicy, at}`; `at` is the date, kept for the week page's "Swapped 7 Dec".
- First design, "Still open": replace the Neon/Vercel/Google line with "Deploying: the Vercel project and its env vars (app/README.md)".

**Step 3: Final checks**

Run from `app/`: `npm test`, `npx tsc --noEmit`, `npm run lint`, `npm run build`, `npm run e2e`.
Expected: all pass. Record the counts for the PR.

**Step 4: Commit and push**

```bash
git add app/README.md docs/plans
git commit -m "docs(app): repo storage setup and deploy steps"
git push
```

**Step 5: Update PR #75**

Rewrite the description in the repo owner's voice (first person, conversational): what's in it, the Vercel setup still to do, the test results with real counts, and `Closes #74`. Mark it ready with `gh pr ready 75` only once every check above has passed.
