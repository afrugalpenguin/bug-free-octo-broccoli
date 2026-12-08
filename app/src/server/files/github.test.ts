import { describe, expect, it } from 'vitest';
import { githubStore } from './github';
import { Conflict, StorageUnavailable } from './types';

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
      return Response.json({ encoding: 'base64', content: Buffer.from(files[path]).toString('base64'), sha: `sha${shas[path]}` });
    }
    const expected = path in files ? `sha${shas[path]}` : undefined;
    if (expected && body.sha === undefined) return Response.json({ message: NO_SHA }, { status: 422 });
    if (body.sha !== expected) return Response.json({ message: 'does not match' }, { status: 409 });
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
  });

  it('says plainly when GitHub refuses or is down, without the token', async () => {
    const refused = githubStore(opts(fakeGitHub({}, { status: 401 }))).read('rotation.json');
    await expect(refused).rejects.toThrow(StorageUnavailable);
    await expect(refused).rejects.not.toThrow(/t0k/);
    await expect(githubStore(opts(fakeGitHub({}, { status: 503 }))).read('rotation.json')).rejects.toThrow(StorageUnavailable);
    await expect(githubStore(opts(fakeGitHub({}, { status: 503 }))).write('swaps.json', '{}', null, 'm')).rejects.toThrow(StorageUnavailable);
  });

  it('refuses a bad repo name and any file not on the list', async () => {
    expect(() => githubStore({ ...opts(fakeGitHub()), repo: '../evil' })).toThrow();
    await expect(githubStore(opts(fakeGitHub())).read('../x' as never)).rejects.toThrow(/Not a data file/);
  });
});
