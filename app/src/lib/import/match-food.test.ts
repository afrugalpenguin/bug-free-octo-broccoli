import { describe, expect, it } from 'vitest';
import { loadPlanFromFiles } from '../plan/load-files';
import { aisleFor, matchFood, singular } from './match-food';

const plan = loadPlanFromFiles();
const top = (name: string) => matchFood(name, plan.foods)[0]?.key ?? null;

describe('singular', () => {
  it('handles the plurals recipes use', () => {
    expect(singular('tomatoes')).toBe('tomato');
    expect(singular('chillies')).toBe('chilli');
    expect(singular('radishes')).toBe('radish');
    expect(singular('anchovies')).toBe('anchovy');
    expect(singular('leaves')).toBe('leaf');
    expect(singular('hummus')).toBe('hummus');
    expect(singular('couscous')).toBe('couscous');
  });
});

describe('matchFood', () => {
  it('finds the obvious ones', () => {
    expect(top('olive oil')).toBe('olive_oil');
    expect(top('oil')).toBe('olive_oil');
    expect(top('chopped tomatoes')).toBe('chopped_tomatoes');
    expect(top('lean beef mince')).toBe('beef_mince_5');
    expect(top('red onion')).toBe('red_onion');
    expect(top('garlic')).toBe('garlic');
    expect(top('ground cumin')).toBe('cumin');
    expect(top('ground coriander')).toBe('ground_coriander');
    expect(top('butter')).toBe('butter');
    expect(top('chicken stock')).toBe('chicken_stock');
    expect(top('chicken stock cube')).toBe('chicken_stock_cube');
  });

  it('uses synonyms and spellings', () => {
    expect(top('zucchini')).toBe('courgette');
    expect(top('cilantro')).toBe('fresh_herbs');
    expect(top('fresh coriander')).toBe('fresh_herbs');
    expect(top('mince')).toBe('beef_mince_5');
    expect(top('greek yogurt')).toBe('greek_yoghurt');
    expect(top('scallions')).toBe('spring_onion');
    expect(top('red bell pepper')).toBe('pepper');
    expect(top('jalape\u{f1}os')).toBe('jalapenos_jarred');
    expect(top('bone-in chicken thighs')).toBe('chicken_thigh_bonein');
    expect(top('chicken thighs')).toBe('chicken_thigh_boneless');
  });

  it('ignores prep and size words', () => {
    expect(top('large finely chopped onion')).toBe('onion');
    expect(top('fresh baby spinach')).toBe('spinach_fresh');
    expect(top('frozen peas')).toBe('frozen_peas');
    expect(top('large sweet potato')).toBe('sweet_potato');
  });

  it('matches on the M&W name too', () => {
    expect(top('houmous')).toBe('hummus');
    expect(top('pak choi')).toBe('bok_choy');
  });

  it('does not turn black pepper into a capsicum', () => {
    expect(matchFood('Salt and pepper', plan.foods).map((c) => c.key)).not.toContain('pepper');
    expect(matchFood('freshly ground black pepper', plan.foods).map((c) => c.key)).not.toContain('pepper');
  });

  it('returns at most five, best first', () => {
    const c = matchFood('chicken', plan.foods);
    expect(c.length).toBeLessThanOrEqual(5);
    for (let i = 1; i < c.length; i++) expect(c[i - 1].score).toBeGreaterThanOrEqual(c[i].score);
    expect(matchFood('', plan.foods)).toEqual([]);
    expect(matchFood('xylophone', plan.foods)).toEqual([]);
  });
});

describe('aisleFor', () => {
  it('uses the aisle the recipes already give a food', () => {
    expect(aisleFor('beef_mince_5', plan.foods, plan.recipes)).toBe('meat');
    expect(aisleFor('chopped_tomatoes', plan.foods, plan.recipes)).toBe('tinned');
    expect(aisleFor('olive_oil', plan.foods, plan.recipes)).toBe('cupboard');
    // garlic is "fresh" in most recipes and "frozen" for the cubes.
    expect(aisleFor('garlic', plan.foods, plan.recipes)).toBe('fresh');
  });

  it('guesses when no recipe uses the food', () => {
    const none = {};
    expect(aisleFor('chicken_stock', plan.foods, none)).toBe('cupboard');
    expect(aisleFor('frozen_peas', plan.foods, none)).toBe('frozen');
    expect(aisleFor('salmon_fillet', plan.foods, none)).toBe('fish');
    expect(aisleFor('halloumi', plan.foods, none)).toBe('dairy');
    expect(aisleFor('broccoli', plan.foods, none)).toBe('fresh');
  });
});
