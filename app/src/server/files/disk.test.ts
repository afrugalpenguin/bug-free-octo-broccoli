import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { diskStore } from './disk';
import { Conflict } from './types';

let dir: string;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'fd-disk-')); });
afterEach(() => { rmSync(dir, { recursive: true, force: true }); });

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

  it('keeps an LF file as LF when it is overwritten', async () => {
    writeFileSync(join(dir, 'rotation.json'), '{\n  "a": 1\n}\n');
    const s = diskStore(dir);
    const r = (await s.read('rotation.json'))!;
    await s.write('rotation.json', '{\n  "a": 2\n}\n', r.sha, 'msg');
    expect(readFileSync(join(dir, 'rotation.json'), 'utf8')).toBe('{\n  "a": 2\n}\n');
  });

  it('refuses a sha for a file that does not exist', async () => {
    const s = diskStore(dir);
    await expect(s.write('swaps.json', '{}\n', 'f'.repeat(40), 'msg')).rejects.toThrow(Conflict);
  });

  it('moves the sha on after a write, so the old one conflicts', async () => {
    writeFileSync(join(dir, 'rotation.json'), '{}\n');
    const s = diskStore(dir);
    const before = (await s.read('rotation.json'))!;
    await s.write('rotation.json', '{\n  "a": 2\n}\n', before.sha, 'msg');
    const after = (await s.read('rotation.json'))!;
    expect(after.sha).not.toBe(before.sha);
    await expect(s.write('rotation.json', '{}\n', before.sha, 'msg')).rejects.toThrow(Conflict);
  });
});
