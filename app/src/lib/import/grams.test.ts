import { describe, expect, it } from 'vitest';
import { toGrams } from './grams';
import { parseIngredientLine } from './parse-line';

const g = (line: string, key: string | null) => toGrams(parseIngredientLine(line), key);

describe('toGrams', () => {
  it('converts metric directly and confidently', () => {
    expect(g('500g lean beef mince', 'beef_mince_5')).toEqual({ grams: 500, confident: true });
    expect(g('1kg passata', 'passata')).toEqual({ grams: 1000, confident: true });
    expect(g('200ml chicken stock', 'chicken_stock')).toEqual({ grams: 200, confident: true });
    expect(g('1.2L vegetable stock', 'vegetable_stock')).toEqual({ grams: 1200, confident: true });
    expect(g('2 x 400g tins chopped tomatoes', 'chopped_tomatoes')).toEqual({ grams: 800, confident: true });
  });

  it('converts imperial weights', () => {
    expect(g('8 oz cheddar', 'cheddar').grams).toBe(227);
    expect(g('1 lb potatoes', 'baby_potato').grams).toBe(454);
  });

  it('uses the data spoon weights', () => {
    expect(g('1 tbsp olive oil', 'olive_oil')).toEqual({ grams: 14, confident: true });
    expect(g('2 tbsp olive oil', 'olive_oil').grams).toBe(28);
    expect(g('2 tbsp tomato puree', 'tomato_puree').grams).toBe(30);
    expect(g('2 tsp ground cumin', 'cumin').grams).toBe(5);
    expect(g('\u{bd} tsp ground cumin', 'cumin').grams).toBe(1.25);
    expect(g('3 tbsp smoked paprika', 'smoked_paprika').grams).toBe(23);
    expect(g('1 tbsp honey', 'honey').grams).toBe(21);
    expect(g('1 tsp dried oregano', 'oregano').grams).toBe(1);
  });

  it('weighs cups by food', () => {
    expect(g('1 cup oats', 'oats')).toEqual({ grams: 90, confident: true });
    expect(g('2 cups chicken stock', 'chicken_stock')).toEqual({ grams: 480, confident: true });
    expect(g('1 cup chopped mango', 'mango')).toEqual({ grams: 240, confident: false });
  });

  it('weighs counted things from the data', () => {
    expect(g('2 eggs', 'egg')).toEqual({ grams: 116, confident: true });
    expect(g('1 red pepper, diced', 'pepper')).toEqual({ grams: 160, confident: true });
    expect(g('1 red onion, finely chopped', 'red_onion')).toEqual({ grams: 150, confident: true });
    expect(g('2 garlic cloves, crushed', 'garlic')).toEqual({ grams: 6, confident: true });
    expect(g('Juice of 1 lime', 'lime_juice')).toEqual({ grams: 30, confident: true });
    expect(g('1 tin chickpeas, drained', 'chickpeas_drained')).toEqual({ grams: 240, confident: true });
    expect(g('2 tins chopped tomatoes', 'chopped_tomatoes')).toEqual({ grams: 800, confident: true });
  });

  it('flags guesses as not confident', () => {
    expect(g('a knob of butter', 'butter')).toEqual({ grams: 10, confident: false });
    expect(g('3 tomatoes', 'tomatoes').confident).toBe(false);
    expect(g('1 tin jackfruit', null)).toEqual({ grams: 400, confident: false });
    expect(g('Zest of 1 lemon', 'lemon_juice')).toEqual({ grams: 5, confident: false });
  });

  it('gives nothing without a quantity or a known count', () => {
    expect(g('Salt and pepper', null)).toEqual({ grams: null, confident: false });
    expect(g('Greek yoghurt', 'greek_yoghurt')).toEqual({ grams: null, confident: false });
    expect(g('2 jackfruit', null)).toEqual({ grams: null, confident: false });
  });
});
