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

// GitHub's own words from an error body, or '' if it didn't send any.
async function githubMessage(res: Response): Promise<string> {
  try {
    const j = await res.json() as { message?: unknown };
    return typeof j.message === 'string' ? j.message : '';
  } catch {
    return '';
  }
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
        let j: { encoding?: string; content?: string; sha: string };
        try {
          j = await res.json() as typeof j;
        } catch {
          throw new StorageUnavailable(`GitHub sent back something I couldn't read for ${name}.`);
        }
        if (j.encoding !== 'base64' || typeof j.content !== 'string') {
          throw new StorageUnavailable(`${name} is too big for the contents API (over 1 MB).`);
        }
        // I hand back LF text, as the disk store does, so a file committed
        // with CRLF doesn't look different depending on where I read it.
        const decoded = Buffer.from(j.content, 'base64').toString('utf8');
        value = { text: decoded.replace(/\r\n/g, '\n'), sha: j.sha };
      }
      cache.set(name, { at: now(), value });
      return value;
    },

    async write(name, text, sha, message) {
      assertDataFile(name);
      const body: Record<string, string> = {
        message, branch: o.branch, content: Buffer.from(text, 'utf8').toString('base64'),
      };
      if (sha !== null) body.sha = sha;
      // I drop the cache before the PUT, not after. If the commit lands but
      // the answer is lost, I must not keep serving the old text.
      cache.delete(name);
      let res: Response;
      try {
        res = await doFetch(url(name), { method: 'PUT', headers, body: JSON.stringify(body) });
      } catch {
        throw new StorageUnavailable('Could not reach GitHub.');
      }
      if (res.ok) {
        // GitHub's reads can lag a commit by a moment, so the page after the
        // redirect could show the old file. I know what I wrote, and the
        // answer tells me its new sha, so I cache that. Without a sha I
        // leave the cache dropped and the next read asks GitHub.
        let newSha: unknown;
        try { newSha = ((await res.json()) as { content?: { sha?: unknown } })?.content?.sha; } catch { /* no body */ }
        if (typeof newSha === 'string' && newSha) {
          cache.set(name, { at: now(), value: { text: text.replace(/\r\n/g, '\n'), sha: newSha } });
        }
        return;
      }
      // 409: the sha I sent is stale.
      if (res.status === 409) throw new Conflict(`${name} changed`);
      if (res.status === 422) {
        // GitHub also uses 422 for plain bad requests. I only call it a
        // conflict when I sent no sha and GitHub says it wanted one, which
        // means someone created the file after I looked. Anything else must
        // not be retried as a conflict, so I pass GitHub's message on.
        const said = await githubMessage(res);
        if (sha === null && /\bsha\b/i.test(said)) throw new Conflict(`${name} changed`);
        throw new Error(`GitHub would not save ${name}: ${said || 'invalid request (422)'}`);
      }
      throw unavailable(res.status);
    },
  };
}
