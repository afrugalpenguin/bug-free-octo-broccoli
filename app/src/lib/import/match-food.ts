// Finds which entry in my food table an ingredient name means. It is a plain
// token-overlap score with a few synonym hints, not anything clever: the
// import screen always shows me the candidates, so a near miss costs a click.

import type { Food, Recipe } from '../plan/types';

export interface Candidate {
  key: string;
  score: number;
}

// Spellings and plurals the simple rules below would get wrong.
const IRREGULAR: Record<string, string> = {
  leaves: 'leaf', loaves: 'loaf', halves: 'half',
  chillies: 'chilli', chilies: 'chilli', chili: 'chilli', chile: 'chilli', chiles: 'chilli',
  yogurt: 'yoghurt', yogurts: 'yoghurt', yoghurts: 'yoghurt',
  houmous: 'hummus', hummous: 'hummus',
  zucchini: 'courgette', zucchinis: 'courgette', courgettes: 'courgette',
  cilantro: 'coriander', scallion: 'spring onion', scallions: 'spring onion',
  garbanzo: 'chickpea', garbanzos: 'chickpea',
  shrimp: 'prawn', shrimps: 'prawn',
  cornstarch: 'cornflour',
};

export function singular(w: string): string {
  if (IRREGULAR[w]) return IRREGULAR[w];
  if (w.length <= 3 || /(ss|us|is)$/.test(w)) return w;
  if (w.endsWith('ies')) return `${w.slice(0, -3)}y`;
  if (/(ches|shes|xes|zes)$/.test(w)) return w.slice(0, -2);
  if (w.endsWith('oes')) return w.slice(0, -2);
  if (w.endsWith('s')) return w.slice(0, -1);
  return w;
}

export function tokens(s: string): string[] {
  const flat = s
    .normalize('NFD')
    .replace(/[\u{300}-\u{36f}]/gu, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/\bbone[\s-]*in\b/g, 'bonein')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  if (!flat) return [];
  return flat.split(' ').flatMap((t) => singular(t).split(' '));
}

// Words I drop from the query before a second, slightly discounted, pass. They
// describe the prep or the size, not the food.
const ADJ = new Set([
  'fresh', 'freshly', 'large', 'small', 'medium', 'big', 'extra', 'finely', 'roughly', 'thinly',
  'coarsely', 'chopped', 'diced', 'sliced', 'minced', 'crushed', 'grated', 'peeled', 'deseeded',
  'halved', 'quartered', 'cubed', 'shredded', 'torn', 'trimmed', 'ripe', 'whole', 'lean', 'skinless',
  'organic', 'free', 'range', 'good', 'quality', 'unsalted', 'white', 'brown', 'yellow', 'little',
  'of', 'a', 'an', 'the', 'some', 'about', 'approx', 'for', 'to', 'taste', 'serve', 'optional',
  'plus', 'into', 'cut', 'piece', 'chunk', 'and', 'heaped', 'level', 'generous', 'virgin', 'baby',
  'mild', 'hot', 'mature', 'tinned', 'canned', 'can', 'tin', 'pack', 'bag', 'jar',
]);

// Words that say how a food is stored or measured. They count for a quarter, so
// "chickpeas" still finds chickpeas_drained and McCance and Widdowson's long
// names ("flesh only, raw") do not drown the word that matters.
const WEAK = new Set([
  'ground', 'dried', 'dry', 'drained', 'cooked', 'raw', 'jarred', 'tinned', 'canned', 'made', 'up',
  'with', 'water', 'flesh', 'only', 'average', 'retail', 'content', 'unfortified', 'purchased',
  'boiled', 'unsalted', 'salted', 're', 'heated', 'english', 'in', 'and', 'skin', 'plain', 'smooth',
  'farmed', 'old', 'reduced', 'green', 'variety', 'light', 'dark', 'mixed',
]);

const weight = (t: string) => (WEAK.has(t) ? 0.25 : /^\d+$/.test(t) ? 0.5 : 1);

function editDistanceAtMostOne(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  let j = 0;
  let edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i++; j++; continue; }
    if (++edits > 1) return false;
    if (a.length > b.length) i++;
    else if (b.length > a.length) j++;
    else { i++; j++; }
  }
  return edits + (a.length - i) + (b.length - j) <= 1;
}

function tokenMatch(a: string, b: string): number {
  if (a === b) return 1;
  if (a.length >= 5 && b.length >= 5 && editDistanceAtMostOne(a, b)) return 0.8;
  return 0;
}

// A weighted Dice score: how much of each side the other side covers.
function overlap(q: string[], c: string[]): number {
  if (!q.length || !c.length) return 0;
  let mq = 0;
  let wq = 0;
  for (const t of q) {
    wq += weight(t);
    mq += weight(t) * Math.max(...c.map((u) => tokenMatch(t, u)));
  }
  let mc = 0;
  let wc = 0;
  for (const u of c) {
    wc += weight(u);
    mc += weight(u) * Math.max(...q.map((t) => tokenMatch(t, u)));
  }
  return (mq + mc) / (wq + wc);
}

function containsRun(hay: string[], needle: string[]): boolean {
  outer: for (let i = 0; i + needle.length <= hay.length; i++) {
    for (let j = 0; j < needle.length; j++) if (hay[i + j] !== needle[j]) continue outer;
    return true;
  }
  return false;
}

// Exact phrase is a full match; a phrase inside a longer name scores less the
// more extra words there are.
function phraseScore(q: string[], p: string[]): number {
  if (q.length === p.length && containsRun(q, p)) return 1;
  if (containsRun(q, p)) return 0.7 + 0.2 * (p.length / q.length);
  return 0;
}

// Hints from what recipes call things to my keys. I only list the ones the
// overlap score gets wrong or ties on.
const SYNONYMS: [string, string][] = [
  ['oil', 'olive_oil'], ['vegetable oil', 'olive_oil'], ['sunflower oil', 'olive_oil'],
  ['rapeseed oil', 'olive_oil'], ['cooking oil', 'olive_oil'], ['neutral oil', 'olive_oil'],
  ['neutral flavoured oil', 'olive_oil'], ['extra virgin olive oil', 'olive_oil'],
  ['mince', 'beef_mince_5'], ['beef mince', 'beef_mince_5'], ['minced beef', 'beef_mince_5'],
  ['ground beef', 'beef_mince_5'], ['steak mince', 'beef_mince_5'],
  ['chicken thigh', 'chicken_thigh_boneless'], ['chicken thigh fillet', 'chicken_thigh_boneless'],
  ['bonein chicken thigh', 'chicken_thigh_bonein'],
  ['chicken breast fillet', 'chicken_breast'], ['chicken sausage', 'chicken_sausage'],
  ['sausage', 'chicken_sausage'],
  ['courgette', 'courgette'],
  ['coriander', 'fresh_herbs'], ['fresh coriander', 'fresh_herbs'], ['parsley', 'fresh_herbs'],
  ['basil', 'fresh_herbs'], ['mint', 'fresh_herbs'], ['dill', 'fresh_herbs'], ['chive', 'fresh_herbs'],
  ['rosemary', 'fresh_herbs'], ['thyme', 'fresh_herbs'], ['herb', 'fresh_herbs'],
  ['ground coriander', 'ground_coriander'], ['coriander seed', 'ground_coriander'],
  ['ground cumin', 'cumin'], ['cumin seed', 'cumin'],
  ['spring onion', 'spring_onion'], ['green onion', 'spring_onion'],
  ['onion', 'onion'], ['white onion', 'onion'], ['brown onion', 'onion'], ['yellow onion', 'onion'],
  ['red pepper', 'pepper'], ['yellow pepper', 'pepper'], ['green pepper', 'pepper'],
  ['orange pepper', 'pepper'], ['bell pepper', 'pepper'], ['capsicum', 'pepper'],
  ['chilli', 'red_chilli'], ['fresh chilli', 'red_chilli'], ['green chilli', 'red_chilli'],
  ['chilli flake', 'chilli_flakes'], ['crushed chilli', 'chilli_flakes'], ['chilli powder', 'chilli_flakes'],
  ['dried chilli flake', 'chilli_flakes'],
  ['prawn', 'prawns_raw'], ['king prawn', 'prawns_raw'], ['cooked prawn', 'prawns_cooked'],
  ['garlic clove', 'garlic'], ['garlic cube', 'garlic'], ['garlic powder', 'garlic_granules'],
  ['chopped tomato', 'chopped_tomatoes'], ['tinned tomato', 'chopped_tomatoes'],
  ['canned tomato', 'chopped_tomatoes'], ['plum tomato', 'chopped_tomatoes'],
  ['tinned chopped tomato', 'chopped_tomatoes'], ['tomato', 'tomatoes'],
  ['tomato paste', 'tomato_puree'], ['tomato puree', 'tomato_puree'],
  ['greek yoghurt', 'greek_yoghurt'], ['natural yoghurt', 'greek_yoghurt'], ['yoghurt', 'greek_yoghurt'],
  ['coconut milk', 'coconut_milk_light'],
  ['chickpea', 'chickpeas_drained'], ['kidney bean', 'kidney_beans_drained'],
  ['cannellini bean', 'cannellini_drained'], ['white bean', 'cannellini_drained'],
  ['butter bean', 'butter_beans_drained'], ['mixed bean', 'mixed_beans_drained'],
  ['spaghetti', 'pasta_dry'], ['penne', 'pasta_dry'], ['fusilli', 'pasta_dry'], ['rigatoni', 'pasta_dry'],
  ['macaroni', 'pasta_dry'], ['pasta', 'pasta_dry'],
  ['parmigiano reggiano', 'parmesan'], ['grana padano', 'parmesan'],
  ['caster sugar', 'sugar'], ['granulated sugar', 'sugar'], ['brown sugar', 'sugar'],
  ['lemon', 'lemon_juice'], ['lemon zest', 'lemon_juice'], ['lime', 'lime_juice'], ['lime zest', 'lime_juice'],
  ['spinach', 'spinach_fresh'], ['baby spinach', 'spinach_fresh'],
  ['potato', 'baby_potato'], ['new potato', 'baby_potato'], ['salad potato', 'baby_potato'],
  ['breadcrumb', 'breadcrumbs_wholemeal'], ['panko', 'breadcrumbs_wholemeal'],
  ['paprika', 'smoked_paprika'], ['sweet paprika', 'smoked_paprika'],
  ['tamari', 'soy_sauce'], ['dijon mustard', 'mustard'], ['wholegrain mustard', 'mustard'],
  ['english mustard', 'mustard'],
  ['mixed seed', 'seeds_nuts'], ['pumpkin seed', 'seeds_nuts'], ['sunflower seed', 'seeds_nuts'],
  ['creme fraiche', 'creme_fraiche_half'], ['egg', 'egg'],
  ['salad', 'salad_leaves'], ['lettuce', 'salad_leaves'], ['rocket', 'salad_leaves'],
  ['mushroom', 'mushrooms'], ['chestnut mushroom', 'mushrooms'],
  ['pak choi', 'bok_choy'], ['bacon', 'pancetta'], ['lardon', 'pancetta'],
  ['stock cube', 'chicken_stock_cube'], ['stock', 'chicken_stock'],
  ['jalapeno', 'jalapenos_jarred'], ['peanut', 'peanuts_roasted'], ['seed', 'seeds_nuts'],
  ['whole chicken', 'chicken_roast_meat'], ['banana shallot', 'shallot'],
];

// Phrases that contain a key's word but are not that food.
const BLOCKS: [string, string][] = [
  ['black pepper', 'pepper'], ['white pepper', 'pepper'], ['salt and pepper', 'pepper'],
  ['peppercorn', 'pepper'], ['cayenne pepper', 'pepper'], ['ground pepper', 'pepper'],
  ['cracked pepper', 'pepper'], ['pepper to taste', 'pepper'],
  ['ground ginger', 'ginger'], ['peanut butter', 'butter'], ['butter bean', 'butter'],
];

interface Entry { key: string; keyT: string[]; mwT: string[] | null }
interface Index { entries: Entry[]; synonyms: [string[], string][] }

const cache = new WeakMap<Record<string, Food>, Index>();

function indexFor(foods: Record<string, Food>): Index {
  let ix = cache.get(foods);
  if (!ix) {
    const entries = Object.entries(foods)
      .filter(([k]) => !k.startsWith('_'))
      .map(([key, f]) => ({
        key,
        keyT: tokens(key.replace(/_/g, ' ')),
        mwT: typeof f.mw_name === 'string' ? tokens(f.mw_name) : null,
      }));
    const synonyms = SYNONYMS.filter(([, k]) => k in foods).map(([p, k]) => [tokens(p), k] as [string[], string]);
    ix = { entries, synonyms };
    cache.set(foods, ix);
  }
  return ix;
}

// The pass without prep words is discounted so a key that names the prep
// ("chopped_tomatoes") still beats the bare food ("tomatoes") by a clear margin.
const STRIP = 0.85;

export function matchFood(name: string, foods: Record<string, Food>): Candidate[] {
  const full = tokens(name);
  if (!full.length) return [];
  const stripped = full.filter((t) => !ADJ.has(t));
  const strip = stripped.length ? stripped : full;
  const { entries, synonyms } = indexFor(foods);
  const scores = new Map<string, number>();
  const bump = (k: string, s: number) => { if (s > (scores.get(k) ?? 0)) scores.set(k, s); };

  for (const e of entries) {
    bump(e.key, Math.max(overlap(full, e.keyT), STRIP * overlap(strip, e.keyT)));
    // M&W names are long and sometimes shared (chilli oil is "Oil, olive"), so
    // they only ever help a little.
    if (e.mwT) bump(e.key, 0.8 * Math.max(overlap(full, e.mwT), STRIP * overlap(strip, e.mwT)));
  }
  for (const [p, k] of synonyms) bump(k, Math.max(phraseScore(full, p), STRIP * phraseScore(strip, p)));

  const joined = ` ${full.join(' ')} `;
  for (const [phrase, k] of BLOCKS) if (joined.includes(` ${tokens(phrase).join(' ')} `)) scores.delete(k);

  return [...scores]
    .filter(([, s]) => s >= 0.35)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 5)
    .map(([key, s]) => ({ key, score: Math.round(s * 1000) / 1000 }));
}

// My guess at a shelf when no recipe uses the food yet. Order matters: stock
// and spice words win over the meat in "chicken stock".
const AISLE_GUESS: [RegExp, string][] = [
  [/stock|cube|spice|paste|sauce|oil|vinegar|rice|pasta|lentil|oat|flour|sugar|honey|seed|nut|chutney|powder|dry/, 'cupboard'],
  [/^frozen|stir_fry|yorkshire|gyoza|pizza_dough/, 'frozen'],
  [/drained|chopped_tomatoes|passata|coconut_milk|tinned/, 'tinned'],
  [/salmon|prawn|mackerel|cod|haddock|fish|anchov|sardine|mussel|squid|trout/, 'fish'],
  [/chicken|beef|pork|lamb|mince|steak|gammon|ham|bacon|pancetta|chorizo|sausage|turkey|pepperoni|duck/, 'meat'],
  [/cheese|cheddar|feta|mozzarella|halloumi|parmesan|ricotta|yoghurt|yogurt|milk|cream|butter|egg|hummus/, 'dairy'],
  [/bread|roll|wrap|bagel|pitta|naan|bun|crumb|tortilla/, 'bakery'],
];

const aisleCache = new WeakMap<Record<string, Recipe>, Map<string, Map<string, number>>>();

function aisleCounts(recipes: Record<string, Recipe>): Map<string, Map<string, number>> {
  let counts = aisleCache.get(recipes);
  if (!counts) {
    counts = new Map();
    for (const r of Object.values(recipes)) {
      for (const i of r.ingredients ?? []) {
        if (!i.aisle) continue;
        const m = counts.get(i.food) ?? new Map<string, number>();
        m.set(i.aisle, (m.get(i.aisle) ?? 0) + 1);
        counts.set(i.food, m);
      }
    }
    aisleCache.set(recipes, counts);
  }
  return counts;
}

export function aisleFor(foodKey: string, foods: Record<string, Food>, recipes: Record<string, Recipe>): string {
  const m = aisleCounts(recipes).get(foodKey);
  if (m && m.size) return [...m].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0][0];
  for (const [re, aisle] of AISLE_GUESS) if (re.test(foodKey)) return aisle;
  // A raw M&W food that is none of the above is most likely veg or fruit.
  const mw = foods[foodKey]?.mw_name;
  return typeof mw === 'string' && /\braw\b|fresh/i.test(mw) ? 'fresh' : 'cupboard';
}
