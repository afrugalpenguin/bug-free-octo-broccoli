import { describe, expect, it } from 'vitest';
import { updateFile } from './update';
import { Conflict, SaveConflict, StorageUnavailable, type FileStore } from './types';

// A store that checks the sha like the real ones do. The first `others` writes
// find that someone else saved first: their edit appends 'y' and moves the sha
// on, so my write is refused.
function shared(others: number, text: string | null = '{}\n') {
  let current = text;
  let version = 0;
  const reads: boolean[] = [];
  const writes: { sha: string | null; message: string }[] = [];
  const store: FileStore = {
    async read(_name, opts) {
      reads.push(!!opts?.fresh);
      return current === null ? null : { text: current, sha: `s${version}` };
    },
    async write(_name, t, sha, message) {
      writes.push({ sha, message });
      if (others-- > 0) { current = `${current ?? ''}y`; version++; }
      const now = current === null ? null : `s${version}`;
      if (sha !== now) throw new Conflict('moved');
      current = t;
      version++;
    },
  };
  return { store, get text() { return current; }, reads, writes };
}

// The pause between retries, skipped so the tests stay quick.
const noSleep = async () => {};

describe('updateFile', () => {
  it('applies the change and writes it with the sha it read', async () => {
    const f = shared(0);
    await updateFile(f.store, 'swaps.json', t => `${t}x`, 'msg');
    expect(f.text).toBe('{}\nx');
    expect(f.writes).toEqual([{ sha: 's0', message: 'msg' }]);
  });

  it('passes null for a missing file and creates it', async () => {
    const f = shared(0, null);
    await updateFile(f.store, 'swaps.json', t => (t === null ? 'new' : 'old'), 'msg');
    expect(f.text).toBe('new');
    expect(f.writes).toEqual([{ sha: null, message: 'msg' }]);
  });

  it('skips the write when the change gives back the same text', async () => {
    const f = shared(0);
    await updateFile(f.store, 'swaps.json', t => t!, 'msg');
    expect(f.text).toBe('{}\n');
    expect(f.writes).toEqual([]);
  });

  it('leaves a missing file missing when the change gives back null', async () => {
    const f = shared(0, null);
    await updateFile(f.store, 'swaps.json', t => t, 'msg');
    expect(f.text).toBeNull();
    expect(f.writes).toEqual([]);
  });

  it('refuses to turn an existing file into nothing', async () => {
    const f = shared(0);
    await expect(updateFile(f.store, 'swaps.json', () => null, 'msg')).rejects.toThrow();
    expect(f.writes).toEqual([]);
  });

  it('re-reads and re-applies after a conflict, keeping both edits', async () => {
    const f = shared(2);
    await updateFile(f.store, 'swaps.json', t => `${t}x`, 'msg', { sleep: noSleep });
    expect(f.text).toBe('{}\nyyx');
    expect(f.reads).toEqual([true, true, true]);
    expect(f.writes.map(w => w.sha)).toEqual(['s0', 's1', 's2']);
  });

  it('gives up after 3 tries', async () => {
    const f = shared(3);
    await expect(updateFile(f.store, 'swaps.json', t => `${t}x`, 'msg', { sleep: noSleep }))
      .rejects.toThrow(SaveConflict);
    expect(f.writes).toHaveLength(3);
  });

  it('pauses a jittered 200-500ms before each retry, and not after the last', async () => {
    const f = shared(3);
    const log: string[] = [];
    const reads = f.store.read;
    f.store.read = (n, o) => { log.push('read'); return reads(n, o); };
    const sleep = async (ms: number) => {
      expect(ms).toBeGreaterThanOrEqual(200);
      expect(ms).toBeLessThanOrEqual(500);
      log.push('sleep');
    };
    await expect(updateFile(f.store, 'swaps.json', t => `${t}x`, 'msg', { sleep })).rejects.toThrow(SaveConflict);
    expect(log).toEqual(['read', 'sleep', 'read', 'sleep', 'read']);
  });

  it('does not pause when the first write goes through', async () => {
    const f = shared(0);
    let slept = 0;
    await updateFile(f.store, 'swaps.json', t => `${t}x`, 'msg', { sleep: async () => { slept++; } });
    expect(slept).toBe(0);
  });

  it('cleans the message up as a commit subject', async () => {
    const f = shared(0);
    await updateFile(f.store, 'swaps.json', t => `${t}x`, `feat(recipes):\n add ${'x'.repeat(100)}`);
    expect(f.writes[0].message).toMatch(/^feat\(recipes\): add x+\.\.\.$/);
    expect(f.writes[0].message).toHaveLength(72);
  });

  it('lets an error from the change through without retrying', async () => {
    const f = shared(0);
    await expect(updateFile(f.store, 'swaps.json', () => { throw new Error('bad'); }, 'msg')).rejects.toThrow('bad');
    expect(f.reads).toHaveLength(1);
  });

  it('does not retry when storage is unavailable', async () => {
    const f = shared(0);
    f.store.write = async () => { throw new StorageUnavailable('down'); };
    await expect(updateFile(f.store, 'swaps.json', t => `${t}x`, 'msg')).rejects.toThrow(StorageUnavailable);
    expect(f.reads).toHaveLength(1);
  });
});
