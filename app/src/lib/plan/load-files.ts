// Reads data/*.json into a Plan. Used by the import script and the tests; the
// running app reads the plan from the database instead.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Food, Plan, Recipe, Rotation, Scaffold } from './types';

// Scripts and tests run from app/, so the repo's data/ is one level up.
export const DATA_DIR = process.env.PLAN_DATA_DIR ?? join(process.cwd(), '..', 'data');

const read = (dir: string, name: string) => JSON.parse(readFileSync(join(dir, name), 'utf8'));
const dropNotes = <T>(o: Record<string, T>) =>
  Object.fromEntries(Object.entries(o).filter(([k]) => !k.startsWith('_'))) as Record<string, T>;

// foods.json wins over products.json if a key is in both, as in calc.mjs.
export function loadPlanFromFiles(dir = DATA_DIR): Plan {
  const foods = dropNotes<Food>({ ...read(dir, 'products.json'), ...read(dir, 'foods.json') });
  const recipes = dropNotes<Recipe>(read(dir, 'recipes.json'));
  const rotation = read(dir, 'rotation.json') as Rotation;
  const scaffold = read(dir, 'scaffold.json') as Scaffold;
  return { foods, recipes, rotation, scaffold };
}
