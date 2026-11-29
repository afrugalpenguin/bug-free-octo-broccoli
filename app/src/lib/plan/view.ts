// The rest of build.mjs's page helpers, as data for the React views: recipe
// card text, the week menu, the lunch box days, the bank and the overview.

import { ingDisplay } from './basket';
import { lunchboxDayLine, macroLine } from './macros';
import { fillTpl, orderedSlots, orderedWeekdays, rhythmWhen, slotName, type Settings } from './slots';
import { WEEKS, type Day, type Plan, type Recipe } from './types';

export const CATEGORY_TAG: Record<string, [string, string]> = {
  'batch-pot': ['Batch pot', 'dinner'],
  traybake: ['Traybake', 'dinner'],
  roast: ['Roast', 'dinner'],
  'leftover-transform': ['Leftovers', 'dinner'],
  'freezer-bag': ['Freezer bag', 'freezer'],
  scaffold: ['Every week', 'scaffold'],
  bank: ['Bank', 'scaffold'],
};

// An alias card shows its own name with the target's contents.
export function resolveAlias(plan: Plan, id: string): { id: string; recipe: Recipe } | null {
  const r = plan.recipes[id];
  if (!r) return null;
  if (r.alias && plan.recipes[r.alias]) return { id: r.alias, recipe: plan.recipes[r.alias] };
  return { id, recipe: r };
}

export function recipeCardData(plan: Plan, id: string) {
  const own = plan.recipes[id];
  const target = resolveAlias(plan, id);
  if (!own || !target) return null;
  const r = target.recipe;
  const t = r.tags ?? {};
  const meta: string[] = [];
  if (r.serves) meta.push(`Serves ${r.serves}`);
  if (t.activeMinutes) meta.push(`${t.activeMinutes} min hands-on`);
  if (t.passiveMinutes) meta.push(`${t.passiveMinutes} min waiting`);

  const fromLines = (r.from ?? []).map(([src, n]) => {
    const s = plan.recipes[src];
    return { share: n === s?.serves ? 'the whole batch' : `${n} portion${n === 1 ? '' : 's'}`, name: s?.name ?? src, id: src };
  });
  const ingredients = (r.ingredients ?? []).filter(i => i.display).map(i => ({
    text: ingDisplay(i), aside: Boolean(i.basketOnly || i.macroOnly),
  }));
  const previewBits = [
    ...(r.from ?? []).map(([src, n]) => {
      const s = plan.recipes[src];
      const nm = (s?.name ?? src).toLowerCase();
      return n === s?.serves ? `the whole ${nm}` : `${n} portions of ${nm}`;
    }),
    ...ingredients.map(i => i.text),
  ];
  const preview = previewBits.length
    ? previewBits.slice(0, 5).join(' · ') + (previewBits.length > 5 ? ` +${previewBits.length - 5} more` : '')
    : '';
  const source = own.source ?? r.source;
  return {
    id,
    targetId: target.id,
    name: own.name,
    tag: CATEGORY_TAG[r.category ?? ''] ?? null,
    book: source && typeof source === 'object' ? `${source.book}${source.page ? `, p.${source.page}` : ''}` : null,
    link: typeof source === 'string' && /^https?:\/\//.test(source) ? source : null,
    meta: meta.join(' · '),
    classification: own.classification ?? r.classification ?? null,
    notes: r.notes ?? null,
    preview,
    macro: macroLine(plan, target.id),
    needsChecking: Boolean(own.incomplete),
    fromLines,
    ingredients,
    method: r.method ?? [],
    serving: r.serving_suggestion ?? null,
    adults: r.adults ?? null,
  };
}

export type CardData = NonNullable<ReturnType<typeof recipeCardData>>;

export function menuRows(plan: Plan, base: Plan, week: string, s: Settings) {
  const w = plan.rotation.weeks[week];
  const b = base.rotation.weeks[week];
  return orderedSlots(plan, s).map(day => {
    const id = w.dinners[day];
    const isPizza = id === 'scaffold:pizza';
    const name = isPizza
      ? `Pizza night: ${plan.recipes[w.friday_pizza_topping].name.replace(", the Adults'", '')} and margherita`
      : plan.recipes[id]?.name ?? id;
    const seasonal = Object.entries(w.seasonal_swaps ?? {})
      .filter(([, m]) => m[day])
      .map(([season, m]) => ({ season, id: m[day]!, name: plan.recipes[m[day]!]?.name ?? m[day]! }));
    return {
      day,
      label: slotName(plan, day, s.delivery_day),
      id,
      isPizza,
      name,
      macro: isPizza ? null : macroLine(plan, id),
      swapped: id !== b.dinners[day],
      defaultName: b.dinners[day] === 'scaffold:pizza' ? 'Pizza night' : base.recipes[b.dinners[day]]?.name ?? b.dinners[day],
      batches: w.dinner_batches?.[day] ?? 1,
      seasonal,
    };
  });
}

export function lunchboxDays(plan: Plan, week: string, s: Settings) {
  const w = plan.rotation.weeks[week];
  const sched = plan.scaffold.lunch_boxes.protein_schedule;
  return orderedWeekdays(s).filter(d => sched[d]).map(day => {
    const spec = sched[day];
    const proteinId = spec.recipe === 'week' ? w.lunchbox_protein : spec.recipe;
    return {
      day,
      name: plan.rotation.day_names[day as Day],
      protein: `${spec.grams}g ${plan.recipes[proteinId]?.name ?? proteinId}`,
      when: spec.recipe === 'week' ? `cooked on ${slotName(plan, 'sat', s.delivery_day)}` : 'in on the day',
      omega: spec.source === 'smoked_mackerel',
      macro: lunchboxDayLine(plan, week, day),
    };
  });
}

// Where a bank recipe already sits in the rota, read off the seasonal swaps,
// the base rota and any swaps we have made.
export function bankSlots(plan: Plan, base: Plan, id: string) {
  const out: string[] = [];
  const alias = plan.recipes[id]?.alias;
  for (const wk of WEEKS) {
    const week = plan.rotation.weeks[wk];
    for (const [season, map] of Object.entries(week.seasonal_swaps ?? {})) {
      for (const [day, swapId] of Object.entries(map)) {
        if (swapId === id) out.push(`Week ${wk} ${plan.rotation.day_names[day as Day]}, in ${season}`);
      }
    }
    const inBase = Object.values(base.rotation.weeks[wk].dinners);
    if (inBase.includes(id) || (alias && inBase.includes(alias))) out.push(`Week ${wk}, in rotation`);
    for (const [day, d] of Object.entries(week.dinners)) {
      if ((d === id || (alias && d === alias)) && base.rotation.weeks[wk].dinners[day as Day] !== d) {
        out.push(`Week ${wk} ${plan.rotation.day_names[day as Day]}, swapped in`);
      }
    }
  }
  return out;
}

export function overview(plan: Plan, s: Settings) {
  return {
    rhythm: plan.scaffold.rhythm.map(r => ({ when: rhythmWhen(r, s.delivery_day), what: fillTpl(plan, r.what, s.delivery_day) })),
    weeks: WEEKS.map(w => {
      const r = plan.rotation.weeks[w];
      return {
        week: w, theme: r.theme,
        line: [r.traybake, r.roast, r.batch_pot].map(id => plan.recipes[id]?.name ?? id).join(' / '),
      };
    }),
    freezer: plan.scaffold.freezer_bank,
  };
}

// Everything she might want to swap in: the bank first, then every other
// dinner-shaped recipe, filtered by a search. Box parts, dressings and
// scaffold bits are left out because they are not a dinner on their own.
const DINNER_CATEGORIES = new Set(['bank', 'batch-pot', 'traybake', 'roast', 'leftover-transform', 'freezer-bag', 'pizza', 'user']);

export function swapCandidates(plan: Plan, q: string) {
  const needle = q.trim().toLowerCase();
  return Object.entries(plan.recipes)
    .filter(([, r]) => !r.alias && DINNER_CATEGORIES.has(r.category ?? ''))
    .filter(([id, r]) => !needle || r.name.toLowerCase().includes(needle) || id.includes(needle)
      || (r.bucket ?? '').toLowerCase().includes(needle))
    .map(([id, r]) => ({ id, name: r.name, category: r.category ?? '', bucket: r.bucket ?? null,
      macro: macroLine(plan, id), serves: r.serves ?? 1, needsChecking: Boolean(r.incomplete) }))
    .sort((a, b) => Number(b.category === 'bank' || b.category === 'user') - Number(a.category === 'bank' || a.category === 'user')
      || a.name.localeCompare(b.name));
}
