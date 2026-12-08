import { cpSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DATA_DIR, loadPlanFromFiles } from '@/lib/plan/load-files';
import type { Swap } from '@/lib/plan/swaps';
import type { Food, Recipe } from '@/lib/plan/types';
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
  // Each test starts with no swaps, whatever the real data folder holds.
  rmSync(join(dir, 'swaps.json'), { force: true });
  fs = diskStore(dir);
});

afterEach(() => {
  vi.restoreAllMocks();
  rmSync(dir, { recursive: true, force: true });
});

// Wraps the store so a test can see whether anything was written.
function counting(store: FileStore) {
  const writes: string[] = [];
  const s: FileStore = {
    read: (n, o) => store.read(n, o),
    write: (n, t, sha, m) => { writes.push(n); return store.write(n, t, sha, m); },
  };
  return { store: s, writes };
}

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

  it('treats swapping back to the default as a restore, and says so', async () => {
    expect(await saveSwap(fs, { week: '2', day: 'mon', recipeId: 'ee_goulash', potPolicy: 'bank' })).toBe('swapped');
    expect(await saveSwap(fs, { week: '2', day: 'mon', recipeId: files.rotation.weeks['2'].dinners.mon, potPolicy: 'bank' }))
      .toBe('restored');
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

  // My own checks on top of the plan's: the phone sends these values, so I
  // hold each one to a known set and never let an inherited name through.
  it('refuses a week, day or pot policy outside the known set', async () => {
    const ok: Swap = { week: '1', day: 'tue', recipeId: 'ee_goulash', potPolicy: 'bank' };
    for (const bad of [
      { ...ok, week: '9' }, { ...ok, week: '__proto__' }, { ...ok, week: 'constructor' },
      { ...ok, day: 'xyz' }, { ...ok, potPolicy: 'keep' },
    ]) {
      await expect(saveSwap(fs, bad as Swap)).rejects.toThrow(Invalid);
    }
    expect(await fs.read('swaps.json')).toBeNull();
  });

  it('refuses a recipe id that only exists on Object.prototype', async () => {
    for (const recipeId of ['toString', 'constructor', '__proto__', 'hasOwnProperty']) {
      await expect(saveSwap(fs, { week: '1', day: 'tue', recipeId, potPolicy: 'bank' })).rejects.toThrow(Invalid);
    }
    expect(await fs.read('swaps.json')).toBeNull();
  });

  it('refuses to restore a week or day outside the known set', async () => {
    await expect(restoreDinner(fs, '__proto__', 'tue')).rejects.toThrow(Invalid);
    await expect(restoreDinner(fs, '1', 'someday')).rejects.toThrow(Invalid);
    expect(await fs.read('swaps.json')).toBeNull();
  });

  it('skips a hand-edited swap whose recipe is an inherited name', async () => {
    const doc = { _note: 'x', swaps: [{ week: '1', day: 'tue', recipeId: 'toString', potPolicy: 'bank' }] };
    await fs.write('swaps.json', JSON.stringify(doc), null, 'm');
    const { swaps, plan } = await loadPlan(fs);
    expect(swaps).toEqual([]);
    expect(plan.rotation.weeks['1'].dinners.tue).toBe(files.rotation.weeks['1'].dinners.tue);
  });
});

describe('saves that change nothing', () => {
  it('makes no write and no swaps.json when restoring a night with no swap', async () => {
    const c = counting(fs);
    await restoreDinner(c.store, '1', 'tue');
    await saveSwap(c.store, { week: '1', day: 'tue', recipeId: files.rotation.weeks['1'].dinners.tue, potPolicy: 'bank' });
    expect(c.writes).toEqual([]);
    expect(await fs.read('swaps.json')).toBeNull();
  });

  it('makes no write when the night to restore has no swap but others do', async () => {
    await saveSwap(fs, { week: '1', day: 'tue', recipeId: 'ee_goulash', potPolicy: 'bank' });
    const c = counting(fs);
    await restoreDinner(c.store, '2', 'mon');
    expect(c.writes).toEqual([]);
    expect(await listSwaps(fs)).toHaveLength(1);
  });
});

describe('a broken swaps.json', () => {
  const broken = ['not json', 'null', '[]', '"swaps"', '{"swaps": {}}', '{"_note": "x"}'];

  it('reads as no swaps, with a warning, so pages still load', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    for (const text of broken) {
      rmSync(join(dir, 'swaps.json'), { force: true });
      await fs.write('swaps.json', text, null, 'm');
      expect(await listSwaps(fs)).toEqual([]);
      const { plan } = await loadPlan(fs);
      expect(plan.rotation.weeks['1'].dinners.tue).toBe(files.rotation.weeks['1'].dinners.tue);
    }
    expect(warn).toHaveBeenCalled();
  });

  it('is never overwritten by a save', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    for (const text of broken) {
      rmSync(join(dir, 'swaps.json'), { force: true });
      await fs.write('swaps.json', text, null, 'm');
      await expect(saveSwap(fs, { week: '1', day: 'tue', recipeId: 'ee_goulash', potPolicy: 'bank' }))
        .rejects.toThrow(/swaps\.json/);
      await expect(restoreDinner(fs, '1', 'tue')).rejects.toThrow(/swaps\.json/);
      expect(raw('swaps.json')).toBe(text);
    }
  });

  // Reading skips a bad entry, but a save would write the file back without
  // it, so I refuse the save and leave the file exactly as it was.
  it('is never overwritten by a save when one entry is bad', async () => {
    const text = `${JSON.stringify({
      _note: 'x',
      swaps: [
        { week: '2', day: 'mon', recipeId: 'ee_goulash', potPolicy: 'bank' },
        { week: '9', day: 'tue', recipeId: 'x', potPolicy: 'bank' },
      ],
    }, null, 2)}\n`;
    await fs.write('swaps.json', text, null, 'm');
    expect(await listSwaps(fs)).toHaveLength(1);
    const c = counting(fs);
    await expect(saveSwap(c.store, { week: '1', day: 'tue', recipeId: 'ee_goulash', potPolicy: 'bank' }))
      .rejects.toThrow('data/swaps.json is not a list of swaps. Fix it by hand before swapping again.');
    await expect(restoreDinner(c.store, '2', 'mon')).rejects.toThrow(/Fix it by hand/);
    expect(c.writes).toEqual([]);
    expect(raw('swaps.json')).toBe(text);
  });

  it('skips an entry whose date is not a string', async () => {
    const doc = { _note: 'x', swaps: [{ week: '1', day: 'tue', recipeId: 'ee_goulash', potPolicy: 'bank', at: 5 }] };
    await fs.write('swaps.json', JSON.stringify(doc), null, 'm');
    expect(await listSwaps(fs)).toEqual([]);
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

  it('refuses an unsafe id, new or edited, and leaves the file alone', async () => {
    const before = raw('recipes.json');
    const r = { name: 'x', serves: 1, ingredients: [] };
    for (const id of ['__proto__', 'constructor', '_note', 'Soup', 'a/b', '../x', '', 'a'.repeat(81)]) {
      await expect(saveRecipe(fs, id, r, true)).rejects.toThrow(Invalid);
      await expect(saveRecipe(fs, id, r, false)).rejects.toThrow(Invalid);
    }
    expect(raw('recipes.json')).toBe(before);
  });

  it('refuses a recipe with no name', async () => {
    await expect(saveRecipe(fs, 'my_soup', { serves: 1 } as unknown as Recipe, true)).rejects.toThrow(Invalid);
    await expect(saveRecipe(fs, 'my_soup', null as unknown as Recipe, true)).rejects.toThrow(Invalid);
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

  it('refuses an unsafe key and leaves the file alone', async () => {
    const before = raw('products.json');
    const food = { per_100g: { kcal: 1 } };
    for (const key of ['__proto__', 'constructor', '_comment', 'Oat', 'a b', '../x', '', 'a'.repeat(81)]) {
      await expect(saveFood(fs, key, food)).rejects.toThrow(Invalid);
    }
    expect(raw('products.json')).toBe(before);
  });

  it('refuses a food with no per_100g', async () => {
    await expect(saveFood(fs, 'oat_milk', {} as Food)).rejects.toThrow(Invalid);
    await expect(saveFood(fs, 'oat_milk', undefined as unknown as Food)).rejects.toThrow(Invalid);
  });
});
