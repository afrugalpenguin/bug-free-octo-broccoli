// The weekly shopping basket, ported from tools/build.mjs. The lookup tables
// (counted foods, liquids, labels, notes) are copied as they are; the parity
// test compares every line against the planner's built page.

import type { Cycle, Ingredient, Plan, Recipe } from './types';

// One cube per 500ml of made-up stock. The recipe holds the litres, the cube
// count comes from here.
export const ML_PER_STOCK_CUBE = 500;
export const STOCK_CUBE_G = 10;
export const STOCK_CUBE_FOR: Record<string, string> = {
  beef_stock: 'beef_stock_cube',
  chicken_stock: 'chicken_stock_cube',
  vegetable_stock: 'vegetable_stock_cube',
};
export const stockCubes = (ml: number) => Math.max(1, Math.round(ml / ML_PER_STOCK_CUBE));

export function ingDisplay(ing: Ingredient): string {
  const display = ing.display ?? '';
  if (!STOCK_CUBE_FOR[ing.food]) return display;
  const n = stockCubes(ing.grams);
  return `${display} (${n} cube${n === 1 ? '' : 's'})`;
}

export const AISLES: [string, string][] = [
  ['meat', 'Meat'],
  ['fish', 'Fish'],
  ['dairy', 'Dairy'],
  ['bakery', 'Bakery'],
  ['fresh', 'Fruit & Veg'],
  ['frozen', 'Frozen'],
  ['tinned', 'Tinned'],
  ['cupboard', 'Cupboard'],
];

export const weeklyBags = (plan: Plan, cycle: Cycle) =>
  cycle === 1
    ? plan.scaffold.freezer_bank.cycle_1.weekly_bags
    : plan.scaffold.freezer_bank.cycle_2_onwards.weekly_bags;

export interface PlanItem { id: string; n: number }

// Everything a week needs bought, as {recipe, multiplier}. `from` links are
// not followed: a `from` always means portions of a batch already on this
// list at full size.
//
// Two lines differ from build.mjs, and both are no-ops on an unswapped week:
// pizza only goes on the list while Friday is still pizza night, and dinners
// a swap puts on Thursday or Friday (cooked_on_night) are bought too.
export function weekBasketPlan(plan: Plan, week: string, cycle: Cycle): PlanItem[] {
  const { recipes, scaffold } = plan;
  const w = plan.rotation.weeks[week];
  const bags = weeklyBags(plan, cycle);
  const out: PlanItem[] = [];
  const add = (id: string | undefined, n = 1) => { if (id && recipes[id]) out.push({ id, n }); };

  add(w.flapjack);
  add(w.lunchbox_dressing);
  add(w.lunchbox_protein);
  add(w.lunchbox_veg_tray);
  add(w.lunchbox, scaffold.lunch_boxes.total);
  add(w.batch_pot);
  add(w.extra_pot);
  const batches = w.dinner_batches ?? {};
  add(w.traybake, w.traybake === w.dinners.sat ? batches.sat ?? 1 : 1);
  add(w.roast, w.roast === w.dinners.sun ? batches.sun ?? 1 : 1);
  for (const day of ['mon', 'tue', 'wed'] as const) add(w.dinners[day], batches[day] ?? 1);
  add(w.freezer_bag, bags);
  if (w.dinners.fri === 'scaffold:pizza') {
    add(scaffold.friday_pizza.boys.recipe);
    add(w.friday_pizza_topping);
    add(w.friday_salad);
  }
  for (const { id, n } of w.cooked_on_night ?? []) add(id, n);
  add('sandwiches_adults', 2);
  add('sandwiches_boys', 2);
  add('tuna_pasta_salad');
  add('boiled_eggs');
  add('quick_pickled_red_onions');
  add(scaffold.breakfast_bags.recipe, scaffold.breakfast_bags.count);
  add(scaffold.packed_lunch.recipe);
  for (const d of Object.values(scaffold.lunch_boxes.protein_schedule)) {
    if (d.recipe !== 'week') add(d.recipe);
  }
  return out;
}

export interface BasketUse { recipe: string; display: string; n: number; note: string | null }
export interface BasketItem { food: string; aisle: string; grams: number; uses: BasketUse[] }

export function buildBasket(plan: Plan, week: string, cycle: Cycle): Map<string, BasketItem> {
  const items = new Map<string, BasketItem>();
  for (const { id, n } of weekBasketPlan(plan, week, cycle)) {
    const r: Recipe = plan.recipes[id];
    for (const ing of r.ingredients ?? []) {
      if (ing.macroOnly) continue;
      // Made-up stock is bought as cubes, on the same line as the dry cubes.
      const cube = STOCK_CUBE_FOR[ing.food];
      const food = cube ?? ing.food;
      const grams = cube ? stockCubes(ing.grams) * STOCK_CUBE_G : ing.grams;
      const cur = items.get(food) ?? { food, aisle: ing.aisle ?? 'cupboard', grams: 0, uses: [] };
      cur.grams += grams * n;
      cur.uses.push({ recipe: r.name, display: ingDisplay(ing), n, note: r.basket_notes?.[ing.food] ?? null });
      items.set(food, cur);
    }
  }
  return items;
}

const LIQUID = new Set([
  'gravy_made',
  'olive_oil', 'sesame_oil', 'chilli_oil',
  'red_wine_vinegar', 'white_wine_vinegar', 'cider_vinegar', 'rice_vinegar', 'balsamic',
  'soy_sauce', 'worcestershire', 'mirin', 'red_wine', 'passata',
  'milk_semi', 'coconut_milk', 'coconut_milk_light', 'jalapeno_brine',
  'lemon_juice', 'lime_juice',
]);

export function quantity(grams: number, food: string) {
  if (LIQUID.has(food)) {
    return grams >= 1000 ? `${Math.round(grams / 100) / 10}L` : `${Math.round(grams)}ml`;
  }
  if (grams >= 1000) return `${Math.round(grams / 100) / 10}kg`;
  return `${Math.round(grams)}g`;
}

// Foods bought by the unit: [grams per unit, singular, plural]. Counts round up.
export const COUNTED: Record<string, [number, string, string]> = {
  egg: [58, 'egg', 'eggs'],
  pizza_dough: [250, 'dough ball', 'dough balls'],
  banana: [100, 'banana', 'bananas'],
  tortilla_wrap: [30, 'tortilla wrap', 'tortilla wraps'],
  yorkshire_pudding: [20, 'Yorkshire pudding', 'Yorkshire puddings'],
  lemon_juice: [30, 'lemon', 'lemons'],
  beef_stock_cube: [STOCK_CUBE_G, 'beef stock cube', 'beef stock cubes'],
  chicken_stock_cube: [STOCK_CUBE_G, 'chicken stock cube', 'chicken stock cubes'],
  vegetable_stock_cube: [STOCK_CUBE_G, 'vegetable stock cube', 'vegetable stock cubes'],
  grain_pouch: [250, 'rice pouch', 'rice pouches'],
  seeds_nuts: [100, 'bag of mixed seeds', 'bags of mixed seeds'],
  chopped_tomatoes: [400, 'tin chopped tomatoes', 'tins chopped tomatoes'],
  coconut_milk_light: [400, 'tin light coconut milk', 'tins light coconut milk'],
  chickpeas_drained: [240, 'tin chickpeas', 'tins chickpeas'],
  kidney_beans_drained: [240, 'tin kidney beans', 'tins kidney beans'],
  butter_beans_drained: [235, 'tin butter beans', 'tins butter beans'],
  cannellini_drained: [235, 'tin cannellini', 'tins cannellini'],
  mixed_beans_drained: [240, 'tin mixed beans', 'tins mixed beans'],
  sweetcorn_drained: [260, 'tin sweetcorn', 'tins sweetcorn'],
  tuna_drained: [112, 'tin tuna', 'tins tuna'],
  cucumber: [300, 'cucumber', 'cucumbers'],
  broccoli: [350, 'head of broccoli', 'heads of broccoli'],
  wholemeal_roll: [60, 'wholemeal roll', 'wholemeal rolls'],
  pepper: [160, 'pepper', 'peppers'],
  spring_onion: [100, 'bunch spring onions', 'bunches spring onions'],
  frozen_onion: [200, 'bag frozen diced onion', 'bags frozen diced onion'],
};

export const FOOD_NOTE: Record<string, string> = {
  frozen_spinach: 'Sold in 900g bags - about a month of weeks. Check the freezer before buying.',
  chia_seeds: 'A 250g bag lasts 2-3 weeks. Check the level.',
  creatine: 'A tub lasts months. Check before buying.',
  protein_powder: 'A tub lasts weeks. Check before buying.',
};

export const FOOD_LABEL: Record<string, string> = {
  greek_yoghurt: 'Greek yoghurt (full fat)',
  greek_yoghurt_0: '0% Greek yoghurt',
  tenderstem_broccoli: 'tenderstem broccoli',
  cherry_tomatoes: 'cherry tomatoes',
  tomatoes: 'tomatoes (salad)',
  soy_sauce: 'light soy sauce',
  seeds_nuts: 'mixed seeds',
  red_wine_vinegar: 'red wine vinegar',
  white_wine_vinegar: 'white wine vinegar',
  fajita_spice: 'fajita spice',
  tandoori_spice: 'tandoori spice',
  gravy_made: 'gravy - made up',
  mustard: 'Dijon mustard',
  mozzarella: 'mozzarella balls',
  pasta_dry: 'fusilli - pasta twirls, bulk bag',
  salad_leaves: 'mixed salad leaves',
  cheddar: 'mature cheddar',
  oats: 'porridge oats',
};

export function basketLine(it: { food: string; grams: number }) {
  const c = COUNTED[it.food];
  const plain = FOOD_LABEL[it.food] ?? it.food.replace(/_/g, ' ');
  if (!c) return { qty: quantity(it.grams, it.food), label: plain };
  const n = Math.ceil(it.grams / c[0]);
  return { qty: String(n), label: n === 1 ? c[1] : c[2] };
}

export interface BasketRow {
  food: string;
  qty: string;
  label: string;
  note: string | null;
  uses: string[];
  grams: number;
}

// The basket as it is shown: grouped by aisle, heaviest first.
export function basketByAisle(plan: Plan, week: string, cycle: Cycle) {
  const items = buildBasket(plan, week, cycle);
  const byAisle = new Map<string, BasketItem[]>(AISLES.map(([k]) => [k, []]));
  for (const it of items.values()) (byAisle.get(it.aisle) ?? byAisle.get('cupboard')!).push(it);
  return AISLES.map(([key, label]) => {
    const rows = (byAisle.get(key) ?? []).sort((a, b) => b.grams - a.grams).map((it): BasketRow => {
      const l = basketLine(it);
      return {
        food: it.food,
        qty: l.qty,
        label: l.label,
        note: FOOD_NOTE[it.food] ?? null,
        grams: it.grams,
        uses: it.uses.map(u => `${u.display}${u.n > 1 ? ` x${u.n}` : ''} (${u.recipe})${u.note ? ` - ${u.note}` : ''}`),
      };
    });
    return { aisle: key, label, rows };
  }).filter(a => a.rows.length);
}
