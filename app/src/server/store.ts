// Every read and write of household data goes through here, and every
// function takes the household id as its first argument. Callers get that id
// from the signed-in session (see session.ts), never from the request, so
// one household can never reach another's rows.

import { and, eq } from 'drizzle-orm';
import type { DB } from '@/db';
import * as t from '@/db/schema';
import type { Day, Food, Plan, Recipe, Rotation, Scaffold } from '@/lib/plan/types';
import { applySwaps, validateSwap, type PotPolicy, type Swap } from '@/lib/plan/swaps';
import { defaultSettings, WEEKDAY_IDS, type Settings } from '@/lib/plan/slots';

export class NotFound extends Error {}
export class Invalid extends Error {}

// --------------------------------------------------------------- import

// Creates a household and copies a whole plan into it, in one transaction.
export async function createHouseholdFromPlan(db: DB, name: string, plan: Plan) {
  return db.transaction(async tx => {
    const [h] = await tx.insert(t.households).values({
      name,
      deliveryDay: plan.scaffold.defaults.delivery_day,
      anchorDate: plan.scaffold.defaults.anchor_date,
      currentCycle: plan.scaffold.defaults.current_cycle,
    }).returning();
    const foodRows = Object.entries(plan.foods).map(([key, data]) => ({ householdId: h.id, key, data }));
    const recipeRows = Object.entries(plan.recipes).map(([id, data]) => ({ householdId: h.id, id, data }));
    for (let i = 0; i < foodRows.length; i += 200) await tx.insert(t.foods).values(foodRows.slice(i, i + 200));
    for (let i = 0; i < recipeRows.length; i += 200) await tx.insert(t.recipes).values(recipeRows.slice(i, i + 200));
    await tx.insert(t.planDocs).values([
      { householdId: h.id, kind: 'rotation', data: plan.rotation },
      { householdId: h.id, kind: 'scaffold', data: plan.scaffold },
    ]);
    return h;
  });
}

// ----------------------------------------------------------- membership

export async function membershipFor(db: DB, userId: string) {
  const [m] = await db.select().from(t.householdMembers).where(eq(t.householdMembers.userId, userId));
  return m ?? null;
}

// There is one household, so an allowlisted login with no membership yet
// joins it. The first to join becomes its owner.
export async function joinTheHousehold(db: DB, userId: string) {
  return db.transaction(async tx => {
    const [existing] = await tx.select().from(t.householdMembers).where(eq(t.householdMembers.userId, userId));
    if (existing) return existing;
    const all = await tx.select().from(t.households).limit(2);
    if (all.length === 0) throw new NotFound('No household yet - run `npm run db:seed` first.');
    if (all.length > 1) throw new Invalid('More than one household exists; I only know how to join one.');
    const others = await tx.select().from(t.householdMembers).where(eq(t.householdMembers.householdId, all[0].id));
    const [m] = await tx.insert(t.householdMembers).values({
      householdId: all[0].id, userId, role: others.length ? 'admin' : 'owner',
    }).returning();
    return m;
  });
}

// ------------------------------------------------------------------ plan

export async function loadBasePlan(db: DB, householdId: string): Promise<Plan> {
  const [foodRows, recipeRows, docs] = await Promise.all([
    db.select().from(t.foods).where(eq(t.foods.householdId, householdId)),
    db.select().from(t.recipes).where(eq(t.recipes.householdId, householdId)),
    db.select().from(t.planDocs).where(eq(t.planDocs.householdId, householdId)),
  ]);
  const doc = (kind: string) => {
    const d = docs.find(x => x.kind === kind);
    if (!d) throw new NotFound(`This household has no ${kind}`);
    return d.data;
  };
  return {
    foods: Object.fromEntries(foodRows.map(r => [r.key, r.data as Food])),
    recipes: Object.fromEntries(recipeRows.map(r => [r.id, r.data as Recipe])),
    rotation: doc('rotation') as Rotation,
    scaffold: doc('scaffold') as Scaffold,
  };
}

export async function listSwaps(db: DB, householdId: string): Promise<(Swap & { createdBy: string | null; createdAt: Date })[]> {
  const rows = await db.select().from(t.dinnerSwaps).where(eq(t.dinnerSwaps.householdId, householdId));
  return rows.map(r => ({
    week: r.week, day: r.day as Day, recipeId: r.recipeId, potPolicy: r.potPolicy as PotPolicy,
    createdBy: r.createdBy, createdAt: r.createdAt,
  }));
}

// The plan every view runs on: the household's rota with its swaps applied.
// A swap whose recipe has since been deleted is skipped rather than breaking
// every page.
export async function loadPlan(db: DB, householdId: string) {
  const [base, swaps] = await Promise.all([loadBasePlan(db, householdId), listSwaps(db, householdId)]);
  const usable = swaps.filter(s => base.recipes[s.recipeId] && !base.recipes[s.recipeId].alias);
  return { base, swaps: usable, plan: applySwaps(base, usable) };
}

// ----------------------------------------------------------------- swaps

export async function saveSwap(db: DB, householdId: string, userId: string, swap: Swap) {
  const base = await loadBasePlan(db, householdId);
  try { validateSwap(base, swap); } catch (e) { throw new Invalid((e as Error).message); }
  if (base.rotation.weeks[swap.week].dinners[swap.day] === swap.recipeId) {
    // Swapping a night back to its own default is a restore.
    return restoreDinner(db, householdId, swap.week, swap.day);
  }
  await db.insert(t.dinnerSwaps).values({ householdId, ...swap, createdBy: userId })
    .onConflictDoUpdate({
      target: [t.dinnerSwaps.householdId, t.dinnerSwaps.week, t.dinnerSwaps.day],
      set: { recipeId: swap.recipeId, potPolicy: swap.potPolicy, createdBy: userId, createdAt: new Date() },
    });
}

export async function restoreDinner(db: DB, householdId: string, week: string, day: string) {
  await db.delete(t.dinnerSwaps).where(and(
    eq(t.dinnerSwaps.householdId, householdId), eq(t.dinnerSwaps.week, week), eq(t.dinnerSwaps.day, day)));
}

// -------------------------------------------------------------- settings

export async function getSettings(db: DB, householdId: string, userId: string, plan: Plan): Promise<Settings> {
  const [h] = await db.select().from(t.households).where(eq(t.households.id, householdId));
  const [m] = await db.select().from(t.householdMembers)
    .where(and(eq(t.householdMembers.householdId, householdId), eq(t.householdMembers.userId, userId)));
  const d = defaultSettings(plan);
  return {
    delivery_day: h?.deliveryDay ?? d.delivery_day,
    anchor_date: h?.anchorDate ?? d.anchor_date,
    current_cycle: h?.currentCycle ?? d.current_cycle,
    week_start_day: m?.weekStartDay ?? d.week_start_day,
  };
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;

export async function saveSettings(db: DB, householdId: string, userId: string, plan: Plan, s: Partial<Settings>) {
  const allowed = plan.scaffold.defaults.delivery_days_allowed;
  if (s.delivery_day !== undefined && !allowed.includes(s.delivery_day)) throw new Invalid('Delivery day must be Thursday, Friday or Saturday');
  if (s.current_cycle !== undefined && !['auto', '1', '2'].includes(s.current_cycle)) throw new Invalid('Cycle must be auto, 1 or 2');
  if (s.week_start_day !== undefined && !(WEEKDAY_IDS as readonly string[]).includes(s.week_start_day)) throw new Invalid('Not a weekday');
  if (s.anchor_date !== undefined && (!DATE.test(s.anchor_date) || Number.isNaN(Date.parse(s.anchor_date)))) throw new Invalid('Not a date');

  const h: Partial<typeof t.households.$inferInsert> = {};
  if (s.delivery_day !== undefined) h.deliveryDay = s.delivery_day;
  if (s.anchor_date !== undefined) h.anchorDate = s.anchor_date;
  if (s.current_cycle !== undefined) h.currentCycle = s.current_cycle;
  if (Object.keys(h).length) await db.update(t.households).set(h).where(eq(t.households.id, householdId));
  if (s.week_start_day !== undefined) {
    await db.update(t.householdMembers).set({ weekStartDay: s.week_start_day })
      .where(and(eq(t.householdMembers.householdId, householdId), eq(t.householdMembers.userId, userId)));
  }
}

// ----------------------------------------------------------------- ticks

export async function listTicks(db: DB, householdId: string, week: number, cycle: number) {
  const rows = await db.select({ food: t.basketTicks.food }).from(t.basketTicks).where(and(
    eq(t.basketTicks.householdId, householdId), eq(t.basketTicks.week, week), eq(t.basketTicks.cycle, cycle)));
  return new Set(rows.map(r => r.food));
}

export async function setTick(db: DB, householdId: string, userId: string, week: number, cycle: number, food: string, on: boolean) {
  if (![1, 2, 3, 4].includes(week) || ![1, 2].includes(cycle) || !/^[a-z0-9_]{1,80}$/.test(food)) throw new Invalid('Bad tick');
  if (on) {
    await db.insert(t.basketTicks).values({ householdId, week, cycle, food, tickedBy: userId }).onConflictDoNothing();
  } else {
    await db.delete(t.basketTicks).where(and(eq(t.basketTicks.householdId, householdId),
      eq(t.basketTicks.week, week), eq(t.basketTicks.cycle, cycle), eq(t.basketTicks.food, food)));
  }
}

export async function clearTicks(db: DB, householdId: string, week: number, cycle: number) {
  await db.delete(t.basketTicks).where(and(eq(t.basketTicks.householdId, householdId),
    eq(t.basketTicks.week, week), eq(t.basketTicks.cycle, cycle)));
}

// --------------------------------------------------------------- recipes

export async function getRecipeRow(db: DB, householdId: string, id: string) {
  const [r] = await db.select().from(t.recipes).where(and(eq(t.recipes.householdId, householdId), eq(t.recipes.id, id)));
  return r ?? null;
}

export async function saveRecipe(db: DB, householdId: string, userId: string, id: string, data: Recipe, isNew: boolean) {
  if (isNew) {
    const clash = await getRecipeRow(db, householdId, id);
    if (clash) throw new Invalid(`There is already a recipe called ${id}`);
    await db.insert(t.recipes).values({ householdId, id, data, createdBy: userId, updatedBy: userId });
  } else {
    const res = await db.update(t.recipes).set({ data, updatedBy: userId, updatedAt: new Date() })
      .where(and(eq(t.recipes.householdId, householdId), eq(t.recipes.id, id))).returning({ id: t.recipes.id });
    if (!res.length) throw new NotFound(`No recipe called ${id}`);
  }
}

export async function saveFood(db: DB, householdId: string, key: string, data: Food) {
  await db.insert(t.foods).values({ householdId, key, data })
    .onConflictDoUpdate({ target: [t.foods.householdId, t.foods.key], set: { data, updatedAt: new Date() } });
}
