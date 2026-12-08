// Dinner swaps. A swap never edits the rota: applySwaps takes the plan and
// the household's swaps and returns a new plan with them applied, and every
// view runs on that. Taking a swap back is deleting it.
//
// The rule I hold to throughout is to bank food. When a swap frees portions
// of something already being cooked, those portions go to the freezer unless
// the swap explicitly asks for the batch to shrink instead.

import { basketByAisle } from './basket';
import { weekdayAverage, line } from './macros';
import { shortfalls } from './shortfall';
import type { Cycle, Day, Plan, Recipe } from './types';

export type PotPolicy = 'bank' | 'shrink';

export interface Swap {
  week: string;
  day: Day;
  recipeId: string;
  potPolicy: PotPolicy;
  at?: string; // YYYY-MM-DD, when it was made
}

export const DAYS: Day[] = ['fri', 'sat', 'sun', 'mon', 'tue', 'wed', 'thu'];

export class SwapError extends Error {}

// Every rota dinner feeds the four of us. A swapped-in recipe is made in
// whole batches until it covers four, and anything over goes in the freezer.
export const DINNER_PORTIONS = 4;
export const batchesFor = (r: Recipe) => Math.max(1, Math.ceil(DINNER_PORTIONS / (r.serves ?? 1)));
export const bankedPortions = (r: Recipe) => batchesFor(r) * (r.serves ?? 1) - DINNER_PORTIONS;

export function validateSwap(plan: Plan, s: Swap) {
  if (!plan.rotation.weeks[s.week]) throw new SwapError(`There is no week ${s.week}`);
  if (!DAYS.includes(s.day)) throw new SwapError(`There is no day called ${s.day}`);
  const r = plan.recipes[s.recipeId];
  if (!r) throw new SwapError(`There is no recipe called ${s.recipeId}`);
  if (r.alias) throw new SwapError(`${r.name} points at another recipe - swap in that one instead`);
  if (s.potPolicy !== 'bank' && s.potPolicy !== 'shrink') throw new SwapError('Pot policy must be bank or shrink');
}

// Take `n` portions of `id` away from `day`. Banked, they move to the
// freezer split. Shrunk, the batch cooks n fewer portions, so every
// ingredient scales down and the per-portion macros stay the same.
function freePortions(recipes: Record<string, Recipe>, id: string, day: string, policy: PotPolicy) {
  const r = recipes[id];
  const n = r.splits?.[day];
  if (!r.splits || n == null) return;
  const splits = { ...r.splits };
  delete splits[day];
  if (policy === 'bank') {
    splits.freezer = (splits.freezer ?? 0) + n;
    recipes[id] = { ...r, splits };
    return;
  }
  const serves = r.serves ?? 1;
  const left = serves - n;
  if (left <= 0) return; // nothing would be left to cook; keep it rather than lose it
  const k = left / serves;
  recipes[id] = {
    ...r,
    splits,
    serves: left,
    ingredients: (r.ingredients ?? []).map(i => ({ ...i, grams: i.grams * k })),
  };
}

export function applySwaps(plan: Plan, swaps: Swap[]): Plan {
  if (!swaps.length) return plan;
  const recipes = { ...plan.recipes };
  const weeks = { ...plan.rotation.weeks };

  for (const s of swaps) {
    validateSwap(plan, s);
    const base = plan.rotation.weeks[s.week];
    const w = (weeks[s.week] = weeks[s.week] === base
      ? { ...base, dinners: { ...base.dinners }, cooked_on_night: [...(base.cooked_on_night ?? [])],
          dinner_batches: { ...(base.dinner_batches ?? {}) } }
      : weeks[s.week]);
    const old = base.dinners[s.day];
    const n = batchesFor(plan.recipes[s.recipeId]);
    w.dinners[s.day] = s.recipeId;
    w.dinner_batches![s.day] = n;

    // Portions the old dinner took from a pot.
    for (const [pot] of recipes[old]?.from ?? []) freePortions(recipes, pot, s.day, s.potPolicy);

    switch (s.day) {
      case 'sat': {
        // The traybake is cooked in the session. If it also feeds the boxes or
        // the freezer, it still gets made and tonight's share is banked.
        // Otherwise the new dinner takes its place in the session.
        const t = recipes[w.traybake];
        const feedsOthers = t?.splits && Object.keys(t.splits).some(k => k !== 'sat');
        if (feedsOthers) {
          freePortions(recipes, w.traybake, 'sat', s.potPolicy);
          w.cooked_on_night!.push({ id: s.recipeId, n });
        } else {
          w.traybake = s.recipeId;
        }
        break;
      }
      case 'sun':
        w.roast = s.recipeId;
        break;
      case 'thu':
      case 'fri':
        // Thursday's bag is still made and goes in the bank. Friday's pizza
        // leaves the basket on its own, because the basket only buys pizza
        // while Friday is pizza night.
        w.cooked_on_night!.push({ id: s.recipeId, n });
        break;
      default:
        // Monday to Wednesday's dinners are bought straight off the rota.
        break;
    }
  }
  return { ...plan, recipes, rotation: { ...plan.rotation, weeks } };
}

// What a swap changes, for the preview she sees before saving.
export function previewSwap(plan: Plan, existing: Swap[], swap: Swap, cycle: Cycle) {
  const before = applySwaps(plan, existing.filter(s => !(s.week === swap.week && s.day === swap.day)));
  const after = applySwaps(plan, [...existing.filter(s => !(s.week === swap.week && s.day === swap.day)), swap]);

  const flat = (p: Plan) => new Map(basketByAisle(p, swap.week, cycle).flatMap(a => a.rows.map(r => [r.food, r])));
  const b = flat(before), a = flat(after);
  const added = [...a.values()].filter(r => !b.has(r.food)).map(r => `${r.qty} ${r.label}`);
  const removed = [...b.values()].filter(r => !a.has(r.food)).map(r => `${r.qty} ${r.label}`);
  const changed = [...a.values()]
    .filter(r => b.has(r.food) && b.get(r.food)!.qty !== r.qty)
    .map(r => `${r.label}: ${b.get(r.food)!.qty} to ${r.qty}`);

  const potChanges: string[] = [];
  for (const [id, r] of Object.entries(after.recipes)) {
    const was = before.recipes[id];
    if (was === r || !was?.splits) continue;
    const fmt = (x: Recipe) => Object.entries(x.splits ?? {}).map(([k, v]) => `${v} ${k}`).join(', ');
    potChanges.push(`${r.name}: makes ${r.serves} (was ${was.serves}); ${fmt(r)} (was ${fmt(was)})`);
  }

  const gaps = shortfalls(after, swap.week, cycle);
  const gapsBefore = shortfalls(before, swap.week, cycle);
  const known = new Set(gapsBefore.short.map(s => s.food));
  const incoming = plan.recipes[swap.recipeId];
  return {
    batches: batchesFor(incoming),
    bankedPortions: bankedPortions(incoming),
    oldRecipe: before.rotation.weeks[swap.week].dinners[swap.day],
    newRecipe: swap.recipeId,
    basket: { added, removed, changed },
    potChanges,
    shortfalls: gaps.short.filter(s => !known.has(s.food)),
    missingSources: gaps.missing,
    weekdayAverage: { before: line(weekdayAverage(before, swap.week)), after: line(weekdayAverage(after, swap.week)) },
  };
}
