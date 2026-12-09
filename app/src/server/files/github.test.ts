import { describe, expect, it } from 'vitest';
import { githubStore } from './github';
import { Conflict, SaveConflict, StorageUnavailable } from './types';
import { updateFile } from './update';

type Call = { method: string; url: string; body?: Record<string, string> };

// What GitHub really says when a PUT leaves out the sha of a file that exists.
const NO_SHA = 'Invalid request.\n\n"sha" wasn\'t supplied.';

// A fake GitHub. Like the real one, it answers a stale sha with 409 and a
// missing sha for a file that exists with 422. opts.status forces every
// answer, with opts.message as GitHub's message.
function fakeGitHub(files: Record<string, string> = {}, opts: { status?: number; message?: string } = {}) {
  const shas: Record<string, number> = Object.fromEntries(Object.keys(files).map(k => [k, 1]));
  const calls: Call[] = [];
  const fetch = async (url: string, init: RequestInit = {}) => {
    const method = init.method ?? 'GET';
    const body = init.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ method, url, body });
    if (opts.status) return Response.json({ message: opts.message ?? 'nope' }, { status: opts.status });
    const path = new URL(url).pathname.split('/contents/')[1];
    if (method === 'GET') {
      if (!(path in files)) return new Response('{}', { status: 404 });
      // Real GitHub wraps the base64 at 60 characters a line.
      const content = Buffer.from(files[path]).toString('base64').replace(/.{60}/g, '$&\n');
      return Response.json({ encoding: 'base64', content, sha: `sha${shas[path]}` });
    }
    const expected = path in files ? `sha${shas[path]}` : undefined;
    if (expected && body.sha === undefined) return Response.json({ message: NO_SHA }, { status: 422 });
    if (body.sha !== expected) return Response.json({ message: 'does not match' }, { status: 409 });
    files[path] = Buffer.from(body.content, 'base64').toString('utf8');
    shas[path] = (shas[path] ?? 0) + 1;
    // Like GitHub, the answer carries the new blob's sha.
    return Response.json({ content: { sha: `sha${shas[path]}` } }, { status: 200 });
  };
  return { fetch: fetch as typeof globalThis.fetch, calls, files };
}

const opts = (f: ReturnType<typeof fakeGitHub>, now = () => 0) =>
  ({ token: 't0k', repo: 'me/repo', branch: 'main', fetch: f.fetch, now });

// A fetch that always gives the same answer, for the odd cases.
const answer = (res: () => Response | Promise<Response>) =>
  ({ token: 't0k', repo: 'me/repo', branch: 'main', fetch: (async () => res()) as typeof globalThis.fetch, now: () => 0 });

describe('github store', () => {
  it('reads a file from the branch with the token', async () => {
    const f = fakeGitHub({ 'data/rotation.json': '{"a":1}\n' });
    const r = await githubStore(opts(f)).read('rotation.json');
    expect(r).toEqual({ text: '{"a":1}\n', sha: 'sha1' });
    expect(f.calls[0].url).toBe('https://api.github.com/repos/me/repo/contents/data/rotation.json?ref=main');
  });

  it('round-trips text with a pound sign and an emoji through wrapped base64', async () => {
    const f = fakeGitHub({ 'data/swaps.json': '{}' });
    const s = githubStore(opts(f));
    // \u{1F966} is broccoli, a four-byte character in UTF-8.
    const text = `{"note":"${'£2.50 for the \u{1F966} box, '.repeat(10)}"}\n`;
    await s.write('swaps.json', text, 'sha1', 'm');
    expect(f.files['data/swaps.json']).toBe(text);
    expect((await s.read('swaps.json'))!.text).toBe(text);
  });

  it('reads CRLF as LF, like the disk store', async () => {
    const f = fakeGitHub({ 'data/rotation.json': '{\r\n  "a": 1\r\n}\r\n' });
    expect((await githubStore(opts(f)).read('rotation.json'))!.text).toBe('{\n  "a": 1\n}\n');
  });

  it('percent-encodes a branch with a slash and refuses a bad one', async () => {
    const f = fakeGitHub({ 'data/rotation.json': '{}' });
    await githubStore({ ...opts(f), branch: 'feature/x' }).read('rotation.json');
    expect(f.calls[0].url).toMatch(/\?ref=feature%2Fx$/);
    expect(() => githubStore({ ...opts(f), branch: 'a..b' })).toThrow(/Not a branch name/);
    expect(() => githubStore({ ...opts(f), branch: 'a b' })).toThrow(/Not a branch name/);
  });

  it('caches each file on its own, so writing one leaves the other cached', async () => {
    const f = fakeGitHub({ 'data/rotation.json': '{}', 'data/swaps.json': '{}' });
    const s = githubStore(opts(f));
    await s.read('rotation.json');
    await s.read('swaps.json');
    await s.write('swaps.json', '{"x":1}', 'sha1', 'm');
    const gets = () => f.calls.filter(c => c.method === 'GET').length;
    expect(gets()).toBe(2);
    await s.read('rotation.json');
    expect(gets()).toBe(2);
    await s.read('swaps.json', { fresh: true });
    expect(gets()).toBe(3);
  });

  it('serves what it just committed, even while GitHub still reads the old file', async () => {
    const f = fakeGitHub({ 'data/swaps.json': '{}' });
    // GitHub's reads can lag a commit, so this fake keeps answering GETs
    // with the file as it was.
    const lagging = (async (url: string, init: RequestInit = {}) => {
      if ((init.method ?? 'GET') === 'GET') {
        return Response.json({ encoding: 'base64', content: Buffer.from('{}').toString('base64'), sha: 'sha1' });
      }
      return f.fetch(url, init);
    }) as typeof globalThis.fetch;
    const s = githubStore({ ...opts(f), fetch: lagging });
    await s.write('swaps.json', '{"x":1}', 'sha1', 'm');
    expect(await s.read('swaps.json')).toEqual({ text: '{"x":1}', sha: 'sha2' });
    expect(f.calls.filter(c => c.method === 'GET')).toHaveLength(0);
  });

  it('leaves the cache dropped when the answer has no sha in it', async () => {
    const f = fakeGitHub({ 'data/swaps.json': '{}' });
    const bare = (async (url: string, init: RequestInit = {}) => {
      if (init.method === 'PUT') { await f.fetch(url, init); return Response.json({}, { status: 200 }); }
      return f.fetch(url, init);
    }) as typeof globalThis.fetch;
    const s = githubStore({ ...opts(f), fetch: bare });
    await s.read('swaps.json');
    await s.write('swaps.json', '{"x":1}', 'sha1', 'm');
    expect(await s.read('swaps.json')).toEqual({ text: '{"x":1}', sha: 'sha2' });
    expect(f.calls.filter(c => c.method === 'GET')).toHaveLength(2);
  });

  it('drops the cache before the PUT, so a lost answer cannot leave old text', async () => {
    const f = fakeGitHub({ 'data/swaps.json': '{}' });
    const lossy = (async (url: string, init: RequestInit = {}) => {
      if (init.method === 'PUT') { await f.fetch(url, init); throw new TypeError('network'); }
      return f.fetch(url, init);
    }) as typeof globalThis.fetch;
    const s = githubStore({ ...opts(f), fetch: lossy });
    await s.read('swaps.json');
    await expect(s.write('swaps.json', '{"x":1}', 'sha1', 'm')).rejects.toThrow(StorageUnavailable);
    expect((await s.read('swaps.json'))!.text).toBe('{"x":1}');
  });

  it('calls a file too big for the contents API unavailable', async () => {
    const s = githubStore(answer(() => Response.json({ encoding: 'none', content: '', sha: 'x' })));
    await expect(s.read('recipes.json')).rejects.toThrow(StorageUnavailable);
  });

  it('calls a garbled answer or an unreachable GitHub unavailable', async () => {
    const garbled = githubStore(answer(() => new Response('<html>', { status: 200 })));
    await expect(garbled.read('rotation.json')).rejects.toThrow(StorageUnavailable);
    const offline = githubStore(answer(() => { throw new TypeError('fetch failed'); }));
    await expect(offline.read('rotation.json')).rejects.toThrow(StorageUnavailable);
    await expect(offline.write('swaps.json', '{}', null, 'm')).rejects.toThrow(StorageUnavailable);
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

  it('does not call any other 422 a Conflict', async () => {
    // A create that GitHub rejects for some reason other than the sha.
    const bad = githubStore(opts(fakeGitHub({}, { status: 422, message: 'content is not valid Base64' })));
    const created = bad.write('swaps.json', '{}', null, 'm');
    await expect(created).rejects.toThrow(/content is not valid Base64/);
    await expect(created).rejects.not.toThrow(Conflict);
    await expect(created).rejects.not.toThrow(StorageUnavailable);
    // An update with a sha can only get a 422 for a bad request.
    const updated = bad.write('swaps.json', '{}', 'sha1', 'm');
    await expect(updated).rejects.toThrow(/content is not valid Base64/);
    await expect(updated).rejects.not.toThrow(Conflict);
    await expect(updated).rejects.not.toThrow(StorageUnavailable);
    await expect(updated).rejects.not.toThrow(/t0k/);
  });

  it('says plainly when GitHub refuses or is down, without the token', async () => {
    const refused = githubStore(opts(fakeGitHub({}, { status: 401 }))).read('rotation.json');
    await expect(refused).rejects.toThrow(StorageUnavailable);
    await expect(refused).rejects.not.toThrow(/t0k/);
    await expect(githubStore(opts(fakeGitHub({}, { status: 503 }))).read('rotation.json')).rejects.toThrow(StorageUnavailable);
    const down = githubStore(opts(fakeGitHub({}, { status: 503 }))).write('swaps.json', '{}', null, 'm');
    await expect(down).rejects.toThrow(StorageUnavailable);
    await expect(down).rejects.not.toThrow(/t0k/);
    const refusedWrite = githubStore(opts(fakeGitHub({}, { status: 403 }))).write('swaps.json', '{}', 'sha1', 'm');
    await expect(refusedWrite).rejects.toThrow(StorageUnavailable);
    await expect(refusedWrite).rejects.not.toThrow(/t0k/);
  });

  it('refuses a bad repo name and any file not on the list', async () => {
    expect(() => githubStore({ ...opts(fakeGitHub()), repo: '../evil' })).toThrow();
    await expect(githubStore(opts(fakeGitHub())).read('../x' as never)).rejects.toThrow(/Not a data file/);
  });
});

// updateFile and the GitHub store together, so the 409 the store turns into
// a Conflict really does make updateFile read again and retry.
describe('updateFile against the github store', () => {
  // The fake GitHub, where the other person commits to the file just before
  // each of my first `others` PUTs land, so mine gets a 409.
  function racing(others: number) {
    const f = fakeGitHub({ 'data/swaps.json': 'a' });
    const them = githubStore(opts(f));
    const fetch = (async (url: string, init: RequestInit = {}) => {
      if (init.method === 'PUT' && others-- > 0) {
        const r = (await them.read('swaps.json', { fresh: true }))!;
        await them.write('swaps.json', `${r.text}y`, r.sha, 'theirs');
      }
      return f.fetch(url, init);
    }) as typeof globalThis.fetch;
    return { f, store: githubStore({ ...opts(f), fetch }) };
  }
  const noSleep = async () => {};
  const puts = (f: ReturnType<typeof fakeGitHub>) => f.calls.filter(c => c.method === 'PUT' && c.body?.message === 'mine');

  it('reads again after a 409 and keeps both edits', async () => {
    const { f, store } = racing(1);
    await updateFile(store, 'swaps.json', t => `${t}x`, 'mine', { sleep: noSleep });
    expect(f.files['data/swaps.json']).toBe('ayx');
    expect(puts(f).map(c => c.body!.sha)).toEqual(['sha1', 'sha2']);
  });

  it('gives up after 3 tries', async () => {
    const { f, store } = racing(3);
    await expect(updateFile(store, 'swaps.json', t => `${t}x`, 'mine', { sleep: noSleep })).rejects.toThrow(SaveConflict);
    expect(puts(f)).toHaveLength(3);
    expect(f.files['data/swaps.json']).toBe('ayyy');
  });
});
