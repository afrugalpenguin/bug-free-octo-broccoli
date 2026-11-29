import { describe, expect, it } from 'vitest';
import { loadPlanFromFiles } from './load-files';
import { applySwaps, previewSwap, SwapError, type Swap } from './swaps';
import { weekBasketPlan, buildBasket } from './basket';
import { cookThrough } from './cook';
import { perPortion } from './macros';
import { shortfalls } from './shortfall';
import { WEEKS, type Day } from './types';

const plan = loadPlanFromFiles();
const sw = (week: string, day: Day, recipeId: string, potPolicy: Swap['potPolicy'] = 'bank'): Swap =>
  ({ week, day, recipeId, potPolicy });
const planIds = (p: typeof plan, week: string) => weekBasketPlan(p, week, 1).map(i => `${i.id}x${i.n}`);

describe('the unswapped plan', () => {
  it('is returned untouched', () => {
    expect(applySwaps(plan, [])).toBe(plan);
  });

  it.each(WEEKS.flatMap(w => [[w, 1], [w, 2]] as [string, 1 | 2][]))(
    'week %s cycle %s buys everything it eats and makes everything it takes portions from',
    (week, cycle) => {
      expect(shortfalls(plan, week, cycle)).toEqual({ short: [], missing: [] });
    });
});

describe('swapping a pot night', () => {
  it('banks the freed portions by default and keeps the pot full size', () => {
    const p = applySwaps(plan, [sw('1', 'tue', 'ee_goulash')]);
    expect(p.recipes.chilli.splits).toEqual({ wed: 4, freezer: 8 });
    expect(p.recipes.chilli.serves).toBe(12);
    expect(planIds(p, '1')).toContain('chillix1');
    expect(planIds(p, '1')).toContain('ee_goulashx1');
    expect(planIds(p, '1')).not.toContain('chilli_with_ricex1');
    expect(p.recipes.chilli_with_rice).toBe(plan.recipes.chilli_with_rice);
  });

  it('keeps the whole pot for the freezer when both of its nights are swapped', () => {
    const p = applySwaps(plan, [sw('1', 'tue', 'ee_goulash'), sw('1', 'wed', 'ee_chicken_orzo')]);
    expect(p.recipes.chilli.splits).toEqual({ freezer: 12 });
    expect(planIds(p, '1')).toContain('chillix1');
    const split = cookThrough(p, '1', 1, 'fri').steps.find(s => s.splits)!.splits!.find(x => x.recipe === plan.recipes.chilli.name)!;
    const label = plan.recipes.chilli.name.toUpperCase().split(',')[0];
    expect(split.lines).toEqual([`12 portions to a bag for the freezer, labelled ${label} + the month`]);
  });

  it('shrinks the pot only when asked, keeping per-portion macros', () => {
    const p = applySwaps(plan, [sw('1', 'tue', 'ee_goulash', 'shrink')]);
    expect(p.recipes.chilli.serves).toBe(8);
    expect(p.recipes.chilli.splits).toEqual({ wed: 4, freezer: 4 });
    const mince = (r: typeof plan.recipes.chilli) => r.ingredients!.find(i => i.food === 'beef_mince_5')!.grams;
    expect(mince(p.recipes.chilli)).toBeCloseTo(mince(plan.recipes.chilli) * 8 / 12, 9);
    const a = perPortion(plan, 'chilli'), b = perPortion(p, 'chilli');
    expect(b.kcal).toBeCloseTo(a.kcal, 9);
  });
});

describe('serves and batches', () => {
  it('makes a serves-2 recipe twice so it feeds four', () => {
    const p = applySwaps(plan, [sw('1', 'mon', 'ee_sesame_ginger')]);
    expect(planIds(p, '1')).toContain('ee_sesame_gingerx2');
  });

  it('makes a serves-6 recipe once and says the extra two are banked', () => {
    const pv = previewSwap(plan, [], sw('1', 'mon', 'ee_veggie_bol'), 1);
    expect(pv.batches).toBe(1);
    expect(pv.bankedPortions).toBe(2);
  });
});

describe('each night of the week', () => {
  it('Thursday: the freezer bag is still made, and the new dinner is bought', () => {
    const p = applySwaps(plan, [sw('1', 'thu', 'ee_chicken_orzo')]);
    expect(planIds(p, '1')).toContain('pulled_chicken_bagx2');
    expect(planIds(p, '1')).toContain('ee_chicken_orzox1');
    const cold = cookThrough(p, '1', 1, 'fri').steps[6].recipes[0];
    expect(cold.callout).toMatch(/straight into the bank/);
  });

  it('Friday: pizza leaves the basket', () => {
    const p = applySwaps(plan, [sw('1', 'fri', 'ee_chicken_orzo')]);
    const ids = planIds(p, '1');
    expect(ids).not.toContain('margherita_pizzax1');
    expect(ids).not.toContain(`${plan.rotation.weeks['1'].friday_pizza_topping}x1`);
    expect(ids).toContain('ee_chicken_orzox1');
    expect(buildBasket(p, '1', 1).has('pizza_dough')).toBe(false);
  });

  it('Saturday: a plain traybake is replaced in the session', () => {
    const p = applySwaps(plan, [sw('1', 'sat', 'ee_chicken_orzo')]);
    expect(p.rotation.weeks['1'].traybake).toBe('ee_chicken_orzo');
    expect(planIds(p, '1')).not.toContain('paprika_chicken_traybakex1');
  });

  it('Saturday: a traybake that feeds the boxes is still made and tonight is banked', () => {
    const p = applySwaps(plan, [sw('4', 'sat', 'ee_chicken_orzo')]);
    expect(p.rotation.weeks['4'].traybake).toBe('meatball_al_forno');
    expect(p.recipes.meatball_al_forno.splits).toEqual({ lunchbox: 2, freezer: 6 });
    expect(planIds(p, '4')).toContain('ee_chicken_orzox1');
    expect(cookThrough(p, '4', 1, 'fri').steps[3].detail).toMatch(/freezer - dinner tonight is/);
    expect(shortfalls(p, '4', 1)).toEqual({ short: [], missing: [] });
  });

  it('Sunday: losing the roast flags the leftovers that needed it', () => {
    const p = applySwaps(plan, [sw('1', 'sun', 'ee_goulash')]);
    const { short } = shortfalls(p, '1', 1);
    const chicken = short.find(s => s.food === 'chicken_roast_meat');
    expect(chicken?.eatenBy).toContain(plan.recipes.chicken_fajita_bowls.name);
    expect(chicken?.buys).toBe(0);
  });
});

describe('restoring and validating', () => {
  it('dropping the swap gives back the rota default', () => {
    const swaps = [sw('1', 'tue', 'ee_goulash')];
    const restored = applySwaps(plan, swaps.filter(() => false));
    expect(restored).toBe(plan);
  });

  it('refuses things that are not real', () => {
    expect(() => applySwaps(plan, [sw('9', 'tue', 'ee_goulash')])).toThrow(SwapError);
    expect(() => applySwaps(plan, [sw('1', 'xyz' as Day, 'ee_goulash')])).toThrow(SwapError);
    expect(() => applySwaps(plan, [sw('1', 'tue', 'no_such_recipe')])).toThrow(SwapError);
    expect(() => applySwaps(plan, [sw('1', 'tue', 'ee_meatball')])).toThrow(/points at another recipe/);
    expect(() => applySwaps(plan, [{ ...sw('1', 'tue', 'ee_goulash'), potPolicy: 'eat' as never }])).toThrow(SwapError);
  });

  it('does not touch the plan it was given', () => {
    const before = JSON.stringify(plan);
    applySwaps(plan, [sw('1', 'tue', 'ee_goulash', 'shrink'), sw('4', 'sat', 'ee_risotto'), sw('1', 'thu', 'ee_ppcl')]);
    expect(JSON.stringify(plan)).toBe(before);
  });
});

describe('the preview', () => {
  it('lists what changes', () => {
    const pv = previewSwap(plan, [], sw('1', 'tue', 'ee_goulash'), 1);
    expect(pv.oldRecipe).toBe('chilli_with_rice');
    expect(pv.potChanges).toEqual([`${plan.recipes.chilli.name}: makes 12 (was 12); 4 wed, 8 freezer (was 4 tue, 4 wed, 4 freezer)`]);
    expect(pv.basket.added.length + pv.basket.changed.length).toBeGreaterThan(0);
    expect(pv.shortfalls).toEqual([]);
    expect(pv.weekdayAverage.before).not.toBe(pv.weekdayAverage.after);
  });

  it('replaces an existing swap on the same night rather than stacking', () => {
    const pv = previewSwap(plan, [sw('1', 'tue', 'ee_goulash')], sw('1', 'tue', 'ee_chicken_orzo'), 1);
    expect(pv.oldRecipe).toBe('chilli_with_rice');
  });
});
