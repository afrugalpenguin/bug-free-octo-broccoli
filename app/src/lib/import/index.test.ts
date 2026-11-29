import { describe, expect, it } from 'vitest';
import { loadPlanFromFiles } from '../plan/load-files';
import { draftFromLines } from './index';

const plan = loadPlanFromFiles();

describe('draftFromLines', () => {
  it('drafts the everyday lines', () => {
    const lines = [
      '2 tbsp olive oil',
      '1 x 400g tin chopped tomatoes',
      '500g lean beef mince (5% fat)',
      '1 red onion, finely chopped',
      '2 garlic cloves, crushed',
      '\u{bd} tsp ground cumin',
      '200ml chicken stock',
    ];
    const d = draftFromLines(lines, plan);
    expect(d.map((x) => [x.food, x.grams, x.status])).toEqual([
      ['olive_oil', 28, 'matched'],
      ['chopped_tomatoes', 400, 'matched'],
      ['beef_mince_5', 500, 'matched'],
      ['red_onion', 150, 'matched'],
      ['garlic', 6, 'matched'],
      ['cumin', 1.25, 'matched'],
      ['chicken_stock', 200, 'matched'],
    ]);
    expect(d[0].aisle).toBe('cupboard');
    expect(d[1].aisle).toBe('tinned');
    expect(d[2].aisle).toBe('meat');
    expect(d[5].display).toBe('1/2 tsp ground cumin');
  });

  it('asks me to check guesses and leaves unknowns unmatched', () => {
    const [knob, salt, blank] = draftFromLines(['a knob of butter', 'Salt and pepper', 'a pinch of unobtainium'], plan);
    expect(knob).toMatchObject({ food: 'butter', grams: 10, status: 'check', aisle: 'dairy' });
    expect(salt).toMatchObject({ food: null, grams: null, status: 'unmatched', aisle: null });
    expect(blank.status).toBe('unmatched');
  });

  it('skips blank lines and keeps the raw text', () => {
    const d = draftFromLines(['', '  ', '- 2 eggs'], plan);
    expect(d).toHaveLength(1);
    expect(d[0]).toMatchObject({ raw: '- 2 eggs', display: '2 eggs', food: 'egg', grams: 116, status: 'matched' });
  });

  // I feed my own recipes' display strings back through the importer. They
  // were written by hand for a planner, not as import input, so a few lines
  // ("Sunday's share of the joint") can never match; I only want most of them.
  it('round-trips real recipes to the same food keys', () => {
    const ids = ['chilli', 'ragu', 'ee_veggie_bol', 'ee_stir_fry'];
    let hit = 0;
    let total = 0;
    const misses: string[] = [];
    for (const id of ids) {
      const ings = (plan.recipes[id].ingredients ?? []).filter((i) => i.display);
      const drafts = draftFromLines(ings.map((i) => i.display as string), plan);
      ings.forEach((ing, n) => {
        total++;
        if (drafts[n].food === ing.food) hit++;
        else misses.push(`${id}: "${ing.display}" wanted ${ing.food}, got ${drafts[n].food}`);
      });
    }
    const rate = hit / total;
    console.log(`round-trip hit rate ${hit}/${total} = ${(rate * 100).toFixed(1)}%`, misses);
    expect(rate).toBeGreaterThanOrEqual(0.85);
  });
});
