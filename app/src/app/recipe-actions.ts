'use server';

// Adding and editing recipes, and adding a food off a packet label. The
// editor runs in the browser, so everything it sends is checked again here:
// every food key must be one the plan has, and every number has to be sane.

import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { extractRecipeFromHtml } from '@/lib/import';
import { fetchRecipePage, SafeFetchError } from '@/lib/import/safe-fetch';
import type { Recipe } from '@/lib/plan/types';
import { AISLES } from '@/lib/plan/basket';
import { storeErrorMessage } from '@/server/action-errors';
import { getFileStore } from '@/server/files';
import { loadBasePlan, saveFood, saveRecipe } from '@/server/plan-store';
import { signedInOrThrow } from '@/server/session';

const AISLE_KEYS = AISLES.map(([k]) => k) as [string, ...string[]];

const Payload = z.object({
  id: z.string().regex(/^[a-z0-9_]{1,60}$/).nullable(),
  name: z.string().trim().min(1).max(120),
  serves: z.number().int().min(1).max(40),
  source: z.string().trim().max(500),
  bucket: z.string().trim().max(60),
  notes: z.string().trim().max(2000),
  method: z.array(z.string().trim().min(1).max(2000)).max(60),
  ingredients: z.array(z.object({
    food: z.string().regex(/^[a-z0-9_]{1,80}$/),
    grams: z.number().positive().max(20000),
    display: z.string().trim().min(1).max(200),
    aisle: z.enum(AISLE_KEYS),
  })).max(80),
  unmatched: z.array(z.string().trim().min(1).max(200)).max(80),
});

export type RecipePayload = z.infer<typeof Payload>;

// A name like "Constructor" would slug to a key every object already has, so
// I give those a suffix and check clashes with Object.hasOwn below.
const slug = (s: string) => {
  const k = s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 50) || 'recipe';
  return k in Object.prototype ? `${k}_1` : k;
};

// A lost race, GitHub trouble or a clash goes back to the editor as a
// message, so the form keeps what was typed. Anything else is a real fault.
function errorOrThrow(e: unknown): { error: string } {
  const error = storeErrorMessage(e);
  if (error === null) throw e;
  return { error };
}

export async function saveRecipeAction(raw: RecipePayload): Promise<{ error: string }> {
  await signedInOrThrow();
  const parsed = Payload.safeParse(raw);
  if (!parsed.success) return { error: 'Something in the form is not right - check the numbers and try again.' };
  const p = parsed.data;
  let plan;
  try { plan = await loadBasePlan(getFileStore()); } catch (e) { return errorOrThrow(e); }
  const missing = p.ingredients.filter(i => !Object.hasOwn(plan.foods, i.food)).map(i => i.food);
  if (missing.length) return { error: `These foods are not in the food table: ${missing.join(', ')}` };

  const isNew = p.id === null;
  let id = p.id ?? slug(p.name);
  if (isNew) {
    // A new name that clashes gets a number rather than overwriting anything.
    let n = 2;
    const base = id;
    while (Object.hasOwn(plan.recipes, id)) id = `${base}_${n++}`;
  } else if (!Object.hasOwn(plan.recipes, id)) {
    return { error: 'That recipe no longer exists.' };
  }

  // Editing keeps every field the form does not show (splits, finishers,
  // `from` links, tags), so editing a rota recipe here cannot break the rota.
  const before: Partial<Recipe> = isNew ? { category: 'bank' } : plan.recipes[id];
  const data: Recipe = {
    ...before,
    name: p.name,
    serves: p.serves,
    ingredients: p.ingredients,
    method: p.method,
    notes: p.notes || undefined,
    bucket: before.category === 'bank' ? (p.bucket || 'Added by us') : before.bucket,
    unmatched_lines: p.unmatched.length ? p.unmatched : undefined,
    incomplete: p.unmatched.length > 0 || (p.ingredients.length === 0 && !(before.from?.length)) || undefined,
  };
  if (p.source) data.source = /^https?:\/\//.test(p.source) ? p.source : (typeof before.source === 'object' ? before.source : p.source);
  for (const k of Object.keys(data) as (keyof Recipe)[]) if (data[k] === undefined) delete data[k];

  try {
    await saveRecipe(getFileStore(), id, data, isNew);
  } catch (e) {
    return errorOrThrow(e);
  }
  revalidatePath('/', 'layout');
  redirect(`/recipes/${id}?saved=1`);
}

export async function importFromUrlAction(url: string) {
  await signedInOrThrow();
  try {
    const page = await fetchRecipePage(url);
    const r = extractRecipeFromHtml(page.html, page.url);
    if (!r) return { error: 'I could not find a recipe on that page. Try copying the text and pasting it instead.' };
    return { recipe: r };
  } catch (e) {
    if (e instanceof SafeFetchError) return { error: `Could not read that link: ${e.message}` };
    return { error: 'Could not read that link.' };
  }
}

const NewFood = z.object({
  name: z.string().trim().min(2).max(80),
  kcal: z.number().min(0).max(900),
  protein: z.number().min(0).max(100),
  carbs: z.number().min(0).max(100),
  fat: z.number().min(0).max(100),
  fibre: z.number().min(0).max(100),
});

// A food off a packet label, per 100g. It goes in as a product, the way
// products.json holds the things McCance and Widdowson has no entry for.
export async function addFoodAction(raw: z.infer<typeof NewFood>): Promise<{ key: string } | { error: string }> {
  await signedInOrThrow();
  const parsed = NewFood.safeParse(raw);
  if (!parsed.success) return { error: 'Check the label numbers - they are per 100g, so none can be over 100 except kcal.' };
  const { name, ...per } = parsed.data;
  if (per.protein + per.carbs + per.fat + per.fibre > 100.5) return { error: 'Those add up to more than 100g per 100g.' };
  try {
    const plan = await loadBasePlan(getFileStore());
    let key = slug(name);
    for (let n = 2; Object.hasOwn(plan.foods, key); n++) key = `${slug(name)}_${n}`;
    await saveFood(getFileStore(), key, { per_100g: per, source: 'label', label_name: name });
    return { key };
  } catch (e) {
    return errorOrThrow(e);
  }
}
