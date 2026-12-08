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
