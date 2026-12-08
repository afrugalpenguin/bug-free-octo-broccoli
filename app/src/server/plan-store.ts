// Every read and write of the plan goes through here. The plan is the
// data/*.json files in the repo, so a save is a commit (on Vercel) or a file
// write (locally). Nothing here takes a path from the caller: each function
// knows which file it touches.

import { planFromDocs } from '@/lib/plan/load-files';
import { applySwaps, DAYS, validateSwap, type Swap } from '@/lib/plan/swaps';
import { WEEKS, type Food, type Plan, type Recipe } from '@/lib/plan/types';
import { appendEntry, serialize } from './files/json';
import type { DataFile, FileStore } from './files/types';
import { updateFile } from './files/update';

export class NotFound extends Error {}
export class Invalid extends Error {}

async function readJson(fs: FileStore, name: DataFile) {
  const r = await fs.read(name);
  if (!r) throw new NotFound(`data/${name} is missing`);
  return JSON.parse(r.text) as unknown;
}

// The server actions check all of this too, but I check again here because
// these values end up as keys in the files. A key has to start with a letter
// or digit, so it can never be a _note or __proto__, and I refuse anything
// Object.prototype already has (constructor) for the same reason.
const SAFE_KEY = /^[a-z0-9][a-z0-9_]{0,79}$/;
function checkKey(what: string, key: unknown): asserts key is string {
  if (typeof key !== 'string' || !SAFE_KEY.test(key) || key in Object.prototype) {
    throw new Invalid(`That is not a usable ${what} id`);
  }
}

const isWeek = (w: unknown): w is string => (WEEKS as readonly unknown[]).includes(w);
const isDay = (d: unknown) => (DAYS as unknown[]).includes(d);

// ------------------------------------------------------------------ plan

export async function loadBasePlan(fs: FileStore): Promise<Plan> {
  const [foods, products, recipes, rotation, scaffold] = await Promise.all(
    (['foods.json', 'products.json', 'recipes.json', 'rotation.json', 'scaffold.json'] as const).map(n => readJson(fs, n)));
  return planFromDocs({ foods, products, recipes, rotation, scaffold });
}

// The plan every view runs on: the rota with its swaps applied. A swap whose
// recipe has since gone is skipped rather than breaking every page.
export async function loadPlan(fs: FileStore) {
  const [base, swaps] = await Promise.all([loadBasePlan(fs), listSwaps(fs)]);
  const usable = swaps.filter(s => Object.hasOwn(base.recipes, s.recipeId) && !base.recipes[s.recipeId].alias);
  return { base, swaps: usable, plan: applySwaps(base, usable) };
}

// ----------------------------------------------------------------- swaps

const SWAPS_NOTE = 'Dinner swaps made in the app. Each one replaces a rota dinner until it is put back. The app writes this file; edit it by hand only if you must.';

interface SwapsDoc { _note: string; swaps: Swap[] }

const isSwap = (s: unknown): s is Swap => {
  const x = s as Swap;
  return !!x && typeof x === 'object'
    && isWeek(x.week) && isDay(x.day)
    && typeof x.recipeId === 'string' && (x.potPolicy === 'bank' || x.potPolicy === 'shrink')
    && (x.at === undefined || typeof x.at === 'string');
};

// Null for a file that isn't JSON or isn't { swaps: [...] }. Single entries
// that don't look like a swap are dropped rather than failing the whole file,
// and allValid says whether any were.
function parseSwaps(text: string): { doc: SwapsDoc; allValid: boolean } | null {
  let doc: unknown;
  try { doc = JSON.parse(text); } catch { return null; }
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) return null;
  const d = doc as Partial<SwapsDoc>;
  if (!Array.isArray(d.swaps)) return null;
  const swaps = d.swaps.filter(isSwap);
  return { doc: { ...d, _note: d._note ?? SWAPS_NOTE, swaps }, allValid: swaps.length === d.swaps.length };
}

// A save has to start from the file as it is. If someone has broken it by
// hand, even one entry, I refuse to save rather than write over whatever
// they meant: saving would quietly drop the entries I can't read.
function swapsToEdit(text: string | null): SwapsDoc {
  if (text === null) return { _note: SWAPS_NOTE, swaps: [] };
  const parsed = parseSwaps(text);
  if (!parsed?.allValid) throw new Error('data/swaps.json is not a list of swaps. Fix it by hand before swapping again.');
  return parsed.doc;
}

// Sorted so the file diffs cleanly whatever order we swapped in.
const order = (s: Swap) => Number(s.week) * 10 + DAYS.indexOf(s.day);
const sorted = (swaps: Swap[]) => [...swaps].sort((a, b) => order(a) - order(b));
const today = () => new Date().toISOString().slice(0, 10);

// A broken swaps.json shouldn't take every page down with it, so reading it
// falls back to the plain rota and says so in the logs.
export async function listSwaps(fs: FileStore): Promise<Swap[]> {
  const r = await fs.read('swaps.json');
  if (!r) return [];
  const parsed = parseSwaps(r.text);
  if (parsed) return parsed.doc.swaps;
  console.warn('data/swaps.json is not a list of swaps; showing the rota without them');
  return [];
}

// Says which it turned out to be, so the page doesn't call a restore a swap.
export async function saveSwap(fs: FileStore, swap: Swap): Promise<'swapped' | 'restored'> {
  const base = await loadBasePlan(fs);
  // validateSwap looks weeks and recipes up with plain indexing, so on its own
  // it would let __proto__ or toString through. I hold them to the real sets
  // first.
  if (!swap || !isWeek(swap.week) || !isDay(swap.day)) throw new Invalid('Bad week or day');
  if (typeof swap.recipeId !== 'string' || !Object.hasOwn(base.recipes, swap.recipeId)) {
    throw new Invalid(`There is no recipe called ${String(swap.recipeId)}`);
  }
  try { validateSwap(base, swap); } catch (e) { throw new Invalid((e as Error).message); }
  if (base.rotation.weeks[swap.week].dinners[swap.day] === swap.recipeId) {
    // Swapping a night back to its own default is a restore.
    await restoreDinner(fs, swap.week, swap.day);
    return 'restored';
  }
  const entry: Swap = { week: swap.week, day: swap.day, recipeId: swap.recipeId, potPolicy: swap.potPolicy, at: today() };
  await updateFile(fs, 'swaps.json', text => {
    const doc = swapsToEdit(text);
    doc.swaps = sorted([...doc.swaps.filter(s => !(s.week === swap.week && s.day === swap.day)), entry]);
    return serialize(doc);
  }, `feat(swaps): week ${swap.week} ${swap.day} to ${swap.recipeId}`);
  return 'swapped';
}

export async function restoreDinner(fs: FileStore, week: string, day: string) {
  if (!isWeek(week) || !isDay(day)) throw new Invalid('Bad week or day');
  await updateFile(fs, 'swaps.json', text => {
    const doc = swapsToEdit(text);
    const left = doc.swaps.filter(s => !(s.week === week && s.day === day));
    // No swap on that night: nothing to put back, so nothing to save.
    if (left.length === doc.swaps.length) return text;
    doc.swaps = left;
    return serialize(doc);
  }, `feat(swaps): put week ${week} ${day} back to the rota`);
}

// --------------------------------------------------------------- recipes

export async function saveRecipe(fs: FileStore, id: string, data: Recipe, isNew: boolean) {
  checkKey('recipe', id);
  if (!data || typeof data !== 'object' || Array.isArray(data) || typeof data.name !== 'string' || !data.name.trim()) {
    throw new Invalid('A recipe needs a name');
  }
  await updateFile(fs, 'recipes.json', text => {
    if (text === null) throw new NotFound('data/recipes.json is missing');
    const all = JSON.parse(text) as Record<string, unknown>;
    if (isNew && Object.hasOwn(all, id)) throw new Invalid(`There is already a recipe called ${id}`);
    if (!isNew && !Object.hasOwn(all, id)) throw new NotFound(`No recipe called ${id}`);
    all[id] = data;
    return serialize(all);
  }, `feat(recipes): ${isNew ? 'add' : 'edit'} ${data.name}`);
}

// A food off a packet label goes in products.json, appended as text (see
// appendEntry for why).
export async function saveFood(fs: FileStore, key: string, data: Food) {
  checkKey('food', key);
  if (!data || typeof data !== 'object' || !data.per_100g || typeof data.per_100g !== 'object') {
    throw new Invalid('A food needs its values per 100g');
  }
  const foods = JSON.parse((await fs.read('foods.json'))?.text ?? '{}') as Record<string, unknown>;
  if (Object.hasOwn(foods, key)) throw new Invalid(`There is already a food called ${key}`);
  await updateFile(fs, 'products.json', text => {
    if (text === null) throw new NotFound('data/products.json is missing');
    if (Object.hasOwn(JSON.parse(text) as object, key)) throw new Invalid(`There is already a food called ${key}`);
    return appendEntry(text, key, data);
  }, `feat(foods): add ${typeof data.label_name === 'string' ? data.label_name : key}`);
}
