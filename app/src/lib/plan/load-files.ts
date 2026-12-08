// Turns the data/*.json files into a Plan. The app reads them through the
// file store (see src/server/files); the tests read them straight off disk.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Food, Plan, Recipe, Rotation, Scaffold } from './types';

// Scripts and tests run from app/, so the repo's data/ is one level up.
export const DATA_DIR = process.env.PLAN_DATA_DIR ?? join(process.cwd(), '..', 'data');

const read = (dir: string, name: string) => JSON.parse(readFileSync(join(dir, name), 'utf8'));
const dropNotes = <T>(o: Record<string, T>) =>
  Object.fromEntries(Object.entries(o).filter(([k]) => !k.startsWith('_'))) as Record<string, T>;

export interface PlanDocs { foods: unknown; products: unknown; recipes: unknown; rotation: unknown; scaffold: unknown }

// foods.json wins over products.json if a key is in both, as in calc.mjs.
export function planFromDocs(d: PlanDocs): Plan {
  return {
    foods: dropNotes<Food>({ ...(d.products as Record<string, Food>), ...(d.foods as Record<string, Food>) }),
    recipes: dropNotes<Recipe>(d.recipes as Record<string, Recipe>),
    rotation: d.rotation as Rotation,
    scaffold: d.scaffold as Scaffold,
  };
}

export function loadPlanFromFiles(dir = DATA_DIR): Plan {
  return planFromDocs({
    foods: read(dir, 'foods.json'), products: read(dir, 'products.json'), recipes: read(dir, 'recipes.json'),
    rotation: read(dir, 'rotation.json'), scaffold: read(dir, 'scaffold.json'),
  });
}
