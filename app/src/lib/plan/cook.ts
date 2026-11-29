// The Saturday cook-through, as data. Ported from saturdayPanel in
// tools/build.mjs; the page renders these steps top to bottom.

import { weekBasketPlan, weeklyBags } from './basket';
import { fillTpl, WEEKDAY_IDS } from './slots';
import type { Cycle, Day, Plan } from './types';

export interface InlineRecipe { id: string; heading: string; callout: string | null }
export interface Split { recipe: string; lines: string[] }
export interface CookStep {
  n: number;
  title: string;
  detail: string;
  recipes: InlineRecipe[];
  finishers?: { day: string; name: string; text: string }[];
  splits?: Split[];
  nightBefore?: { recipe: string; text: string };
}

export function splitLines(plan: Plan, splits: Record<string, number>, name: string, delivery: string) {
  const label = name.toUpperCase().split(',')[0];
  const dayName = (k: string) =>
    plan.rotation.day_order.includes(k as Day) ? fillTpl(plan, '{{day}}', delivery, k as Day) : k;
  return Object.entries(splits).map(([k, v]) => {
    const dest = k === 'freezer' ? `bag for the freezer, labelled ${label} + the month`
      : k === 'fridge' ? 'tub for the fridge'
      : k === 'lunchbox' ? 'set aside for the lunch boxes'
      : `tub for ${dayName(k)}`;
    return `${v} portions to a ${dest}`;
  });
}

export function cookThrough(plan: Plan, week: string, cycle: Cycle, delivery: string) {
  const { recipes, scaffold } = plan;
  const w = plan.rotation.weeks[week];
  const order = scaffold.cook_order;
  const bags = weeklyBags(plan, cycle);
  const steps: CookStep[] = [];
  const tpl = (t: string) => fillTpl(plan, t, delivery);
  const step = (i: number, detail: string, rest: Omit<CookStep, 'n' | 'title' | 'detail'>) =>
    steps.push({ n: steps.length + 1, title: order[i].step, detail: tpl(detail), ...rest });
  const inline = (id: string | undefined, heading: string | null = null, callout: string | null = null): InlineRecipe[] =>
    id && recipes[id] ? [{ id, heading: heading ?? recipes[id].name, callout }] : [];
  const extraFor = (id: string) => (w.saturday_extras ?? []).find(e => e.recipe === id)?.note ?? null;

  step(0, order[0].detail, { recipes: inline(w.flapjack) });
  step(1, order[1].detail, { recipes: inline(w.lunchbox_veg_tray) });
  step(2, order[2].detail, { recipes: inline(w.lunchbox_protein, null, extraFor(w.lunchbox_protein)) });
  // A Saturday swap that kept the traybake (because it also feeds the boxes or
  // the freezer) means tonight's share is banked and dinner is something else.
  const satSwapped = w.dinners.sat !== w.traybake;
  step(3, satSwapped
    ? `${order[3].detail} Tonight's share goes in the freezer - dinner tonight is ${recipes[w.dinners.sat]?.name ?? w.dinners.sat}.`
    : `${order[3].detail} This is what you are all eating tonight.`, { recipes: inline(w.traybake) });
  step(4, order[4].detail, { recipes: [w.batch_pot, w.extra_pot].flatMap(p => inline(p)) });
  step(5, order[5].detail, { recipes: inline('boiled_eggs') });

  const coldExtras = (w.saturday_extras ?? []).filter(e => e.recipe !== w.lunchbox_protein);
  const bag = recipes[w.freezer_bag];
  const bagNote = w.dinners.thu !== w.freezer_bag
    ? `Thursday has been swapped, so ${bags > 1 ? `all ${bags} go` : 'it goes'} straight into the bank.`
    : bags > 1
      ? 'Cycle 1: make two of these. One is Thursday, one goes straight into the bank.'
      : 'Cycle 2 onwards: one bag. That is Thursday.';
  step(6, order[6].detail, {
    recipes: [
      ...inline(w.freezer_bag, `${bag.name}${bags > 1 ? `, make ${bags}` : ''}`, bagNote),
      ...inline(scaffold.breakfast_bags.recipe, `Breakfast bags, make ${scaffold.breakfast_bags.count}`),
      ...inline(w.lunchbox_dressing),
      ...inline('quick_pickled_red_onions'),
      ...inline('tuna_pasta_salad'),
      ...coldExtras.flatMap(e => inline(e.recipe, `${recipes[e.recipe].name}, Saturday's part`, e.note ?? null)),
    ],
  });

  step(7, `${order[7].detail} ${scaffold.lunch_boxes.build_notes}`, {
    recipes: inline(w.lunchbox, `${recipes[w.lunchbox].name}, build ${scaffold.lunch_boxes.total}`),
    finishers: WEEKDAY_IDS.filter(d => w.lunchbox_finishers[d])
      .map(d => ({ day: d, name: plan.rotation.day_names[d as Day], text: w.lunchbox_finishers[d] })),
  });

  // Where everything goes, read off the splits.
  const splits: Split[] = [];
  for (const { id } of weekBasketPlan(plan, week, cycle)) {
    const r = recipes[id];
    if (!r.splits) continue;
    splits.push({ recipe: r.name, lines: splitLines(plan, r.splits, r.name, delivery) });
  }
  step(8, order[8].detail, { recipes: [], splits });

  const nightBefore = recipes[w.roast]?.night_before;
  if (nightBefore && order[9]) {
    step(9, order[9].detail, { recipes: [], nightBefore: { recipe: recipes[w.roast].name, text: nightBefore } });
  }

  const notMade = scaffold.not_made_saturday.map(x => fillTpl(plan, x.what, delivery, (x.day as Day) ?? null));
  return { steps, notMade };
}
