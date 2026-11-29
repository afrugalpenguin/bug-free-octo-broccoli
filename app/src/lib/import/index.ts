// Ties the import pieces together: ingredient lines in, a draft of my
// ingredient shape out, with a status saying how much I should trust each line.

import type { Plan } from '../plan/types';
import { toGrams } from './grams';
import { aisleFor, matchFood, type Candidate } from './match-food';
import { cleanLine, parseIngredientLine } from './parse-line';

export { parseIngredientLine, cleanLine, normaliseText, type ParsedLine } from './parse-line';
export { toGrams, type GramsResult } from './grams';
export { matchFood, aisleFor, type Candidate } from './match-food';
export { extractRecipeFromHtml, type SchemaRecipe } from './schema-org';
export { parsePastedRecipe, type PastedRecipe } from './parse-text';

export type DraftStatus = 'matched' | 'check' | 'unmatched';

export interface IngredientDraft {
  raw: string;
  food: string | null;
  candidates: Candidate[];
  grams: number | null;
  display: string;
  aisle: string | null;
  status: DraftStatus;
}

// Below this I would rather say "no match" than offer a wild guess as the food.
const MIN_SCORE = 0.5;
// "Matched" needs a strong top score and clear daylight to the runner-up.
const SURE_SCORE = 0.75;
const SURE_GAP = 0.1;

export function draftFromLines(lines: string[], plan: Pick<Plan, 'foods' | 'recipes'>): IngredientDraft[] {
  return lines
    .filter((l) => l.trim())
    .map((raw) => {
      const parsed = parseIngredientLine(raw);
      const candidates = matchFood(parsed.name, plan.foods);
      const [top, next] = candidates;
      const food = top && top.score >= MIN_SCORE ? top.key : null;
      const { grams, confident } = toGrams(parsed, food);
      const clear = !!top && top.score >= SURE_SCORE && (!next || top.score - next.score >= SURE_GAP);
      const status: DraftStatus = food == null ? 'unmatched' : clear && confident ? 'matched' : 'check';
      return {
        raw,
        food,
        candidates,
        grams,
        display: cleanLine(raw),
        aisle: food ? aisleFor(food, plan.foods, plan.recipes) : null,
        status,
      };
    });
}
