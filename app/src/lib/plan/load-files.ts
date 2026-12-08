// Turns the data/*.json files into a Plan. The app reads them through the
// file store (see src/server/files) and hands the parsed files to me here.

import type { Food, Plan, Recipe, Rotation, Scaffold } from './types';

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
