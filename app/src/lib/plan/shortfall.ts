// "Does the week buy everything it eats?" Ported from section 2 of
// tools/audit.mjs, plus a check the audit never needed: every `from` link
// points at something that week actually makes. A swap can break both.

import { weekBasketPlan } from './basket';
import type { Cycle, Plan } from './types';

// The boiled eggs batch covers these salads' eggs, so they are netted off or
// every week would look short on eggs. Copied from audit.mjs.
const EGG_BATCH_COVERS = ['tuna_pasta_salad', 'chopped_salad_w1', 'cucumber_tomato_salad_w2', 'greek_salad_w3', 'tomato_mozzarella_salad_w4'];

export interface Shortfall {
  food: string;
  eats: number;
  buys: number;
  eatenBy: string[];
}

export interface MissingSource { recipe: string; source: string }

export function shortfalls(plan: Plan, week: string, cycle: Cycle) {
  const buy = new Map<string, number>();
  const eat = new Map<string, number>();
  const eatenBy = new Map<string, Set<string>>();
  const items = weekBasketPlan(plan, week, cycle);
  for (const { id, n } of items) {
    for (const i of plan.recipes[id].ingredients ?? []) {
      if (!i.macroOnly) buy.set(i.food, (buy.get(i.food) ?? 0) + i.grams * n);
      if (!i.basketOnly) {
        if (i.food === 'egg' && EGG_BATCH_COVERS.includes(id)) continue;
        eat.set(i.food, (eat.get(i.food) ?? 0) + i.grams * n);
        if (i.macroOnly) {
          const s = eatenBy.get(i.food) ?? new Set();
          s.add(plan.recipes[id].name);
          eatenBy.set(i.food, s);
        }
      }
    }
  }
  const short: Shortfall[] = [];
  for (const [food, g] of eat) {
    const b = buy.get(food) ?? 0;
    const isShort = !buy.has(food) || (g > b * 1.02 && g - b > 20);
    if (isShort) short.push({ food, eats: g, buys: b, eatenBy: [...(eatenBy.get(food) ?? [])] });
  }

  const made = new Set(items.map(i => i.id));
  const missing: MissingSource[] = [];
  for (const { id } of items) {
    for (const [src] of plan.recipes[id].from ?? []) {
      if (!made.has(src)) missing.push({ recipe: plan.recipes[id].name, source: plan.recipes[src]?.name ?? src });
    }
  }
  return { short, missing };
}
