import { describe, expect, it } from 'vitest';
import { parsePastedRecipe } from './parse-text';

describe('parsePastedRecipe', () => {
  it('uses headings when the text has them', () => {
    const text = `Easy Chicken Traybake \u{1f60d}
My go-to midweek dinner, the kids love it.
Serves 4

Ingredients:
- 600g chicken thighs
- 2 red peppers, chunked
- 2 tbsp olive oil
- Salt and pepper

Method
1. Heat the oven to 200C.
2. Toss everything on a tray and roast for 40 minutes.

#traybake #dinner`;
    expect(parsePastedRecipe(text)).toEqual({
      name: 'Easy Chicken Traybake',
      serves: 4,
      ingredients: ['600g chicken thighs', '2 red peppers, chunked', '2 tbsp olive oil', 'Salt and pepper'],
      method: ['Heat the oven to 200C.', 'Toss everything on a tray and roast for 40 minutes.'],
    });
  });

  it('reads markdown-style headings and sub-headings', () => {
    const text = `## Dal
**Ingredients**
For the tarka:
1 tbsp oil
500g red lentils
## Instructions
Rinse the lentils.
Simmer for 20 minutes.`;
    const r = parsePastedRecipe(text);
    expect(r.name).toBe('Dal');
    expect(r.ingredients).toEqual(['1 tbsp oil', '500g red lentils']);
    expect(r.method).toEqual(['Rinse the lentils.', 'Simmer for 20 minutes.']);
  });

  it('guesses without headings', () => {
    const text = `Quick tuna pasta
makes 6
250g pasta
2 tins tuna, drained
\u{bd} cucumber, diced
Salt and pepper
Boil the pasta in salted water until just tender, then drain and cool it under the tap.
Mix everything together and season.`;
    expect(parsePastedRecipe(text)).toEqual({
      name: 'Quick tuna pasta',
      serves: 6,
      ingredients: ['250g pasta', '2 tins tuna, drained', '1/2 cucumber, diced', 'Salt and pepper'],
      method: [
        'Boil the pasta in salted water until just tender, then drain and cool it under the tap.',
        'Mix everything together and season.',
      ],
    });
  });

  it('moves to the method when numbered steps follow the ingredients', () => {
    const text = `Ingredients
200g feta
1 cucumber
1) Chop the cucumber.
2) Crumble over the feta.`;
    const r = parsePastedRecipe(text);
    expect(r.ingredients).toEqual(['200g feta', '1 cucumber']);
    expect(r.method).toEqual(['Chop the cucumber.', 'Crumble over the feta.']);
  });

  it('copes with an empty paste', () => {
    expect(parsePastedRecipe('')).toEqual({ name: '', serves: null, ingredients: [], method: [] });
  });
});
