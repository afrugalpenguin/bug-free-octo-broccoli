import { describe, expect, it } from 'vitest';
import { cleanLine, parseIngredientLine as p } from './parse-line';

const pick = (line: string) => {
  const r = p(line);
  return { quantity: r.quantity, unit: r.unit, name: r.name, note: r.note };
};

describe('parseIngredientLine', () => {
  it('reads spoons and metric units', () => {
    expect(pick('2 tbsp olive oil')).toEqual({ quantity: 2, unit: 'tbsp', name: 'olive oil', note: null });
    expect(pick('200ml chicken stock')).toEqual({ quantity: 200, unit: 'ml', name: 'chicken stock', note: null });
    expect(pick('1.2L vegetable stock')).toMatchObject({ quantity: 1.2, unit: 'l', name: 'vegetable stock' });
    expect(pick('1kg 5% fat beef mince')).toMatchObject({ quantity: 1, unit: 'kg' });
    expect(pick('3 tablespoons honey')).toMatchObject({ quantity: 3, unit: 'tbsp', name: 'honey' });
    expect(pick('250 grams oats')).toMatchObject({ quantity: 250, unit: 'g', name: 'oats' });
    expect(pick('8 oz cheddar')).toMatchObject({ quantity: 8, unit: 'oz' });
    expect(pick('1 lb potatoes')).toMatchObject({ quantity: 1, unit: 'lb', name: 'potatoes' });
  });

  it('handles fractions, mixed numbers and ranges', () => {
    expect(pick('\u{bd} tsp ground cumin')).toMatchObject({ quantity: 0.5, unit: 'tsp', name: 'ground cumin' });
    expect(pick('1/2 red onion, finely chopped')).toMatchObject({ quantity: 0.5, name: 'red onion' });
    expect(pick('1 \u{bd} tsp paprika')).toMatchObject({ quantity: 1.5, unit: 'tsp' });
    expect(pick('1\u{bd} tsp paprika')).toMatchObject({ quantity: 1.5, unit: 'tsp' });
    expect(pick('1 1/2 cups rice')).toMatchObject({ quantity: 1.5, unit: 'cup', name: 'rice' });
    expect(pick('1-2 tsp chilli flakes')).toMatchObject({ quantity: 2, unit: 'tsp' });
    expect(pick('2 to 3 carrots')).toMatchObject({ quantity: 3, unit: null, name: 'carrots' });
    expect(pick('4\u{2013}6 garlic cloves')).toMatchObject({ quantity: 6, unit: 'clove', name: 'garlic' });
  });

  it('multiplies "x" counts and drops the container word', () => {
    expect(pick('2 x 400g tins chopped tomatoes')).toEqual({ quantity: 800, unit: 'g', name: 'chopped tomatoes', note: null });
    expect(pick('1 x 400g tin chopped tomatoes')).toMatchObject({ quantity: 400, unit: 'g', name: 'chopped tomatoes' });
    expect(pick('400g/14oz can chopped tomatoes')).toMatchObject({ quantity: 400, unit: 'g', name: 'chopped tomatoes' });
  });

  it('takes a bracketed weight over a count', () => {
    expect(pick('2 bags (400g) frozen diced onion')).toMatchObject({ quantity: 400, unit: 'g', name: 'frozen diced onion' });
    expect(pick('6 boneless chicken thighs (~600g)')).toMatchObject({ quantity: 600, unit: 'g' });
    expect(pick('2 whole chickens (~1.2kg each)')).toMatchObject({ quantity: 2.4, unit: 'kg' });
  });

  it('splits notes after a comma or in brackets', () => {
    expect(pick('1 red onion, finely chopped')).toEqual({ quantity: 1, unit: null, name: 'red onion', note: 'finely chopped' });
    expect(pick('2 garlic cloves, crushed')).toEqual({ quantity: 2, unit: 'clove', name: 'garlic', note: 'crushed' });
    expect(pick('500g lean beef mince (5% fat)')).toEqual({ quantity: 500, unit: 'g', name: 'lean beef mince', note: '5% fat' });
    expect(pick('1 tbsp soy sauce (glaze)')).toMatchObject({ name: 'soy sauce', note: 'glaze' });
    expect(pick('100g 0% Greek yoghurt - in the night before')).toMatchObject({ name: '0% Greek yoghurt', note: 'in the night before' });
  });

  it('strips bullets and dashes', () => {
    expect(pick('- 2 tbsp olive oil')).toMatchObject({ quantity: 2, unit: 'tbsp', name: 'olive oil' });
    expect(pick('\u{2022} 200g feta')).toMatchObject({ quantity: 200, unit: 'g', name: 'feta' });
    expect(pick('* 1 courgette')).toMatchObject({ quantity: 1, name: 'courgette' });
    expect(pick('\u{1f345} 150g cherry tomatoes')).toMatchObject({ quantity: 150, name: 'cherry tomatoes' });
  });

  it('handles lines with no number', () => {
    expect(pick('Salt and pepper')).toEqual({ quantity: null, unit: null, name: 'Salt and pepper', note: null });
    expect(pick('a knob of butter')).toEqual({ quantity: 1, unit: 'knob', name: 'butter', note: null });
    expect(pick('Handful of cherry tomatoes')).toMatchObject({ quantity: 1, unit: 'handful', name: 'cherry tomatoes' });
    expect(pick('A pinch of sugar')).toMatchObject({ quantity: 1, unit: 'pinch', name: 'sugar' });
    expect(pick('Half a cucumber, diced')).toMatchObject({ quantity: 0.5, unit: null, name: 'cucumber' });
    expect(pick('Salt and pepper, to taste')).toMatchObject({ quantity: null, note: 'to taste' });
  });

  it('turns "juice of" into the juice', () => {
    expect(pick('Juice of 1 lemon')).toMatchObject({ quantity: 1, name: 'lemon juice' });
    expect(pick('Juice of half a lemon')).toMatchObject({ quantity: 0.5, name: 'lemon juice' });
    expect(pick('Zest of 2 lemons')).toMatchObject({ quantity: 2, name: 'lemons zest' });
  });

  it('does not mistake words for units', () => {
    expect(pick('1 lemon')).toMatchObject({ unit: null, name: 'lemon' });
    expect(pick('1 large carrot, grated')).toMatchObject({ unit: null, name: 'large carrot' });
    expect(pick('2 large handfuls spinach')).toMatchObject({ quantity: 2, unit: 'handful', name: 'spinach' });
  });

  it('keeps the raw line and cleans the display', () => {
    expect(p('  - \u{bd} tsp turmeric ').raw).toBe('  - \u{bd} tsp turmeric ');
    expect(cleanLine('  - \u{bd} tsp turmeric ')).toBe('1/2 tsp turmeric');
  });
});
