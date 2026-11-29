import { beforeAll, describe, expect, it } from 'vitest';
import { makePgliteDb, migrateDb, type DB } from '@/db';
import * as t from '@/db/schema';
import { loadPlanFromFiles } from '@/lib/plan/load-files';
import {
  clearTicks, createHouseholdFromPlan, getSettings, Invalid, joinTheHousehold, listSwaps, listTicks,
  loadBasePlan, loadPlan, restoreDinner, saveRecipe, saveSettings, saveSwap, setTick,
} from './store';

const files = loadPlanFromFiles();
let db: DB;
let hid: string;

async function addUser(id: string) {
  await db.insert(t.user).values({ id, name: id, email: `${id}@example.com` });
}

beforeAll(async () => {
  db = makePgliteDb();
  await migrateDb(db, 'pglite');
  hid = (await createHouseholdFromPlan(db, 'Home', files)).id;
  await addUser('alice');
  await addUser('bob');
}, 60_000);

describe('import', () => {
  it('reads back exactly the plan that went in', async () => {
    expect(await loadBasePlan(db, hid)).toEqual(files);
  });

  it('starts the household on the scaffold defaults', async () => {
    const s = await getSettings(db, hid, 'nobody', files);
    expect(s).toEqual({
      delivery_day: files.scaffold.defaults.delivery_day,
      anchor_date: files.scaffold.defaults.anchor_date,
      current_cycle: files.scaffold.defaults.current_cycle,
      week_start_day: files.scaffold.defaults.week_start_day,
    });
  });
});

describe('membership', () => {
  it('the first login owns the household and the second is an admin', async () => {
    expect((await joinTheHousehold(db, 'alice')).role).toBe('owner');
    expect((await joinTheHousehold(db, 'bob')).role).toBe('admin');
    expect((await joinTheHousehold(db, 'alice')).role).toBe('owner');
  });

  it('allows only one owner', async () => {
    await expect(db.update(t.householdMembers).set({ role: 'owner' })).rejects.toThrow();
  });
});

describe('swaps', () => {
  it('saves, replaces and restores a swap', async () => {
    await saveSwap(db, hid, 'alice', { week: '1', day: 'tue', recipeId: 'ee_goulash', potPolicy: 'bank' });
    await saveSwap(db, hid, 'bob', { week: '1', day: 'tue', recipeId: 'ee_chicken_orzo', potPolicy: 'bank' });
    const swaps = await listSwaps(db, hid);
    expect(swaps).toHaveLength(1);
    expect(swaps[0]).toMatchObject({ recipeId: 'ee_chicken_orzo', createdBy: 'bob' });
    const { plan } = await loadPlan(db, hid);
    expect(plan.rotation.weeks['1'].dinners.tue).toBe('ee_chicken_orzo');
    expect(plan.recipes.chilli.splits).toEqual({ wed: 4, freezer: 8 });

    await restoreDinner(db, hid, '1', 'tue');
    expect(await listSwaps(db, hid)).toHaveLength(0);
  });

  it('treats swapping back to the default as a restore', async () => {
    await saveSwap(db, hid, 'alice', { week: '2', day: 'mon', recipeId: 'ee_goulash', potPolicy: 'bank' });
    await saveSwap(db, hid, 'alice', { week: '2', day: 'mon', recipeId: files.rotation.weeks['2'].dinners.mon, potPolicy: 'bank' });
    expect(await listSwaps(db, hid)).toHaveLength(0);
  });

  it('refuses a recipe the household does not have', async () => {
    await expect(saveSwap(db, hid, 'alice', { week: '1', day: 'tue', recipeId: 'nope', potPolicy: 'bank' }))
      .rejects.toThrow(Invalid);
  });
});

describe('scoping', () => {
  it('a second household sees none of the first one\'s swaps, ticks or recipes', async () => {
    const other = (await createHouseholdFromPlan(db, 'Other', files)).id;
    await saveSwap(db, hid, 'alice', { week: '3', day: 'mon', recipeId: 'ee_goulash', potPolicy: 'bank' });
    await setTick(db, hid, 'alice', 3, 1, 'egg', true);
    await saveRecipe(db, hid, 'alice', 'my_soup', { name: 'Soup', serves: 4, ingredients: [] }, true);
    expect(await listSwaps(db, other)).toHaveLength(0);
    expect((await listTicks(db, other, 3, 1)).size).toBe(0);
    expect((await loadBasePlan(db, other)).recipes.my_soup).toBeUndefined();
    // And the swap the other household cannot see still cannot use a recipe it does not have.
    await expect(saveSwap(db, other, 'alice', { week: '3', day: 'mon', recipeId: 'my_soup', potPolicy: 'bank' }))
      .rejects.toThrow(Invalid);
    await db.delete(t.households).where((await import('drizzle-orm')).eq(t.households.id, other));
  });
});

describe('settings', () => {
  it('validates before writing', async () => {
    await expect(saveSettings(db, hid, 'alice', files, { delivery_day: 'mon' })).rejects.toThrow(Invalid);
    await expect(saveSettings(db, hid, 'alice', files, { current_cycle: '3' })).rejects.toThrow(Invalid);
    await expect(saveSettings(db, hid, 'alice', files, { anchor_date: '2026-13-45' })).rejects.toThrow(Invalid);
    await expect(saveSettings(db, hid, 'alice', files, { week_start_day: 'someday' })).rejects.toThrow(Invalid);
  });

  it('shares delivery day across the household and keeps week start per login', async () => {
    await saveSettings(db, hid, 'alice', files, { delivery_day: 'thu', week_start_day: 'mon' });
    const a = await getSettings(db, hid, 'alice', files);
    const b = await getSettings(db, hid, 'bob', files);
    expect(a.delivery_day).toBe('thu');
    expect(b.delivery_day).toBe('thu');
    expect(a.week_start_day).toBe('mon');
    expect(b.week_start_day).toBe('sun');
    await saveSettings(db, hid, 'alice', files, { delivery_day: 'fri', week_start_day: 'sun' });
  });
});

describe('basket ticks', () => {
  it('are per week and cycle, and clearing one leaves the other', async () => {
    await setTick(db, hid, 'alice', 1, 1, 'egg', true);
    await setTick(db, hid, 'bob', 1, 1, 'pepper', true);
    await setTick(db, hid, 'alice', 1, 1, 'pepper', true);
    await setTick(db, hid, 'alice', 1, 2, 'egg', true);
    expect([...await listTicks(db, hid, 1, 1)].sort()).toEqual(['egg', 'pepper']);
    await setTick(db, hid, 'alice', 1, 1, 'pepper', false);
    expect([...await listTicks(db, hid, 1, 1)]).toEqual(['egg']);
    await clearTicks(db, hid, 1, 1);
    expect((await listTicks(db, hid, 1, 1)).size).toBe(0);
    expect([...await listTicks(db, hid, 1, 2)]).toEqual(['egg']);
  });

  it('refuses nonsense', async () => {
    await expect(setTick(db, hid, 'alice', 9, 1, 'egg', true)).rejects.toThrow(Invalid);
    await expect(setTick(db, hid, 'alice', 1, 1, "egg'; drop", true)).rejects.toThrow(Invalid);
  });
});
