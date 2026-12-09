import 'server-only';
import type { EditorInit } from '@/components/RecipeEditor';
import type { IngredientDraft } from '@/lib/import';
import type { Food, Plan, Recipe } from '@/lib/plan/types';

// What the browser-side editor needs, and no more: the food table for
// matching, and each recipe's food/aisle pairs so the matcher can guess the
// aisle the way the rest of our recipes file it.
export function editorData(plan: Plan) {
  const foods: Record<string, Food> = Object.fromEntries(Object.entries(plan.foods).map(([k, f]) =>
    [k, { per_100g: f.per_100g, ...(f.mw_name ? { mw_name: f.mw_name } : {}), ...(f.label_name ? { label_name: f.label_name } : {}) }]));
  const recipes: Record<string, Recipe> = Object.fromEntries(Object.entries(plan.recipes).map(([k, r]) =>
    [k, { name: r.name, ingredients: (r.ingredients ?? []).map(i => ({ food: i.food, grams: i.grams, aisle: i.aisle })) }]));
  const buckets = [...new Set(Object.values(plan.recipes).filter(r => r.category === 'bank').map(r => r.bucket).filter((b): b is string => !!b))];
  return { foods, recipes, buckets };
}

export function initFromRecipe(id: string, r: Recipe): EditorInit {
  const rows: IngredientDraft[] = [
    ...(r.ingredients ?? []).map(i => ({
      raw: i.display ?? i.food.replace(/_/g, ' '), food: i.food, candidates: [], grams: i.grams,
      display: i.display ?? '', aisle: i.aisle ?? 'cupboard', status: 'matched' as const,
    })),
    ...((r.unmatched_lines as string[] | undefined) ?? []).map(raw => ({
      raw, food: null, candidates: [], grams: null, display: raw, aisle: 'cupboard', status: 'unmatched' as const,
    })),
  ];
  return {
    id,
    name: r.name,
    serves: r.serves ?? 4,
    source: typeof r.source === 'string' ? r.source : r.source ? `${r.source.book}${r.source.page ? `, p.${r.source.page}` : ''}` : '',
    bucket: r.bucket ?? '',
    notes: r.notes ?? '',
    method: r.method ?? [],
    rows,
  };
}
