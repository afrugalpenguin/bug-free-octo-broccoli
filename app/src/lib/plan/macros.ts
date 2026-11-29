// A straight port of tools/calc.mjs. The only change is that every function
// takes the plan as an argument instead of reading data/ at import time,
// because in the app the plan comes from the database and swaps change it.
// The parity test runs calc.mjs beside this and expects identical output.

import { KEYS, type Day, type Macros, type Plan } from './types';

export const zero = (): Macros => ({ kcal: 0, protein: 0, carbs: 0, fat: 0, fibre: 0 });

function addFood(plan: Plan, acc: Macros, food: string, grams: number, where: string) {
  const row = plan.foods[food];
  if (!row) throw new Error(`${where}: no food called ${food} in foods.json or products.json`);
  const per = row.per_100g;
  if (!per) throw new Error(`${where}: ${food} has no per_100g block`);
  for (const k of KEYS) acc[k] += ((per[k] ?? 0) * grams) / 100;
}

// Everything a recipe contains, before dividing by portions. basketOnly lines
// are shopping, not food on the plate, so they are skipped.
export function totals(plan: Plan, id: string, seen = new Set<string>()): Macros {
  if (seen.has(id)) throw new Error(`recipes.json: ${id} includes itself`);
  seen.add(id);
  const r = plan.recipes[id];
  if (!r) throw new Error(`recipes.json: no recipe called ${id}`);
  const out = zero();
  for (const ing of r.ingredients ?? []) {
    if (ing.basketOnly) continue;
    addFood(plan, out, ing.food, ing.grams, id);
  }
  for (const [source, portions] of r.from ?? []) {
    const per = perPortion(plan, source, new Set(seen));
    for (const k of KEYS) out[k] += per[k] * portions;
  }
  return out;
}

export function perPortion(plan: Plan, id: string, seen = new Set<string>()): Macros {
  const t = totals(plan, id, seen);
  const n = plan.recipes[id].serves ?? 1;
  return Object.fromEntries(KEYS.map(k => [k, t[k] / n])) as Macros;
}

// Calories to the nearest 5, grams whole, anything under 1g to one decimal.
export const roundKcal = (v: number) => Math.round(v / 5) * 5;
export const roundG = (v: number) => (v < 1 ? Math.round(v * 10) / 10 : Math.round(v));

export function finisherRange(plan: Plan, id: string, base: Macros) {
  const days = plan.recipes[id].finishers;
  if (!days) return { lo: base, hi: base };
  const lo = { ...base }, hi = { ...base };
  for (const items of Object.values(days)) {
    const add = zero();
    for (const [food, grams] of Object.entries(items)) addFood(plan, add, food, grams, id);
    for (const k of KEYS) {
      lo[k] = Math.min(lo[k], base[k] + add[k]);
      hi[k] = Math.max(hi[k], base[k] + add[k]);
    }
  }
  return { lo, hi };
}

// One lunch box on one weekday: the base, that day's protein and that day's
// finisher.
export function lunchboxDay(plan: Plan, weekId: string, day: string) {
  const w = plan.rotation.weeks[weekId];
  const boxId = w.lunchbox;
  const sched = plan.scaffold.lunch_boxes.protein_schedule[day];
  if (!sched) return null;

  const out = perPortion(plan, boxId);
  const proteinId = sched.recipe === 'week' ? w.lunchbox_protein : sched.recipe;
  const protein = perPortion(plan, proteinId);
  for (const k of KEYS) out[k] += protein[k];

  const finisher = plan.recipes[boxId].finishers?.[day] ?? {};
  for (const [food, grams] of Object.entries(finisher)) addFood(plan, out, food, grams, boxId);

  return { macros: out, proteinId, source: sched.source, notes: sched.notes ?? null };
}

export function line(m: Macros, separator = ' · ') {
  return [
    `~${roundKcal(m.kcal)} kcal`,
    `${roundG(m.protein)}g protein`,
    `${roundG(m.carbs)}g carbs`,
    `${roundG(m.fat)}g fat`,
    `${roundG(m.fibre)}g fibre`,
  ].join(separator);
}

export function lunchboxDayLine(plan: Plan, weekId: string, day: string, separator = ' · ') {
  const d = lunchboxDay(plan, weekId, day);
  return d ? line(d.macros, separator) : null;
}

const WEEKDAYS = ['mon', 'tue', 'wed', 'thu', 'fri'] as const;

// Friday is pizza night: what an adult eats is that week's topping plus the
// salad. Any other night, including a swapped-in Friday, is one portion.
export function dinnerMacros(plan: Plan, weekId: string, day: Day): Macros {
  const w = plan.rotation.weeks[weekId];
  const id = w.dinners[day];
  if (id !== 'scaffold:pizza') return perPortion(plan, id);
  const topping = perPortion(plan, w.friday_pizza_topping);
  const salad = perPortion(plan, w.friday_salad);
  const out = zero();
  for (const k of KEYS) out[k] = topping[k] + salad[k];
  return out;
}

// An average weekday per adult: breakfast bag, lunch box and dinner, Monday
// to Friday.
export function weekdayAverage(plan: Plan, weekId: string): Macros {
  const out = zero();
  for (const day of WEEKDAYS) {
    const breakfast = perPortion(plan, plan.scaffold.breakfast_bags.recipe);
    const lunch = lunchboxDay(plan, weekId, day);
    const dinner = dinnerMacros(plan, weekId, day);
    for (const k of KEYS) out[k] += breakfast[k] + (lunch ? lunch.macros[k] : 0) + dinner[k];
  }
  for (const k of KEYS) out[k] /= WEEKDAYS.length;
  return out;
}

export const weekdayAverageLine = (plan: Plan, weekId: string, separator = ' · ') =>
  line(weekdayAverage(plan, weekId), separator);

// Whether a recipe has anything to work macros out from. Bank stubs and
// "needs checking" recipes do not.
export function hasMacros(plan: Plan, id: string) {
  const r = plan.recipes[id];
  if (!r || r.incomplete || r.alias) return false;
  return Boolean(r.ingredients?.length || r.from?.length);
}

export function macrosFor(plan: Plan, id: string) {
  if (!hasMacros(plan, id)) return null;
  const { lo, hi } = finisherRange(plan, id, perPortion(plan, id));
  const span = (a: number, b: number, round: (v: number) => number) =>
    round(a) === round(b) ? `${round(a)}` : `${round(a)}-${round(b)}`;
  return {
    kcal: span(lo.kcal, hi.kcal, roundKcal),
    protein: span(lo.protein, hi.protein, roundG),
    carbs: span(lo.carbs, hi.carbs, roundG),
    fat: span(lo.fat, hi.fat, roundG),
    fibre: span(lo.fibre, hi.fibre, roundG),
  };
}

export function macroLine(plan: Plan, id: string, separator = ' · ') {
  const m = macrosFor(plan, id);
  if (!m) return null;
  return [
    `~${m.kcal} kcal`,
    `${m.protein}g protein`,
    `${m.carbs}g carbs`,
    `${m.fat}g fat`,
    `${m.fibre}g fibre`,
  ].join(separator);
}
