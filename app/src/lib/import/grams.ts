// Turns a parsed quantity and unit into grams for a given food. Every number
// in these tables says where I got it. "data" means I read it off an existing
// line in data/recipes.json, so an imported recipe weighs things the same way
// my own recipes do. Anything I had to guess comes back as not confident, and
// the import screen asks me to check it.

import type { ParsedLine } from './parse-line';

export interface GramsResult {
  grams: number | null;
  confident: boolean;
}

// [grams, fromData]
type W = [number, boolean];

// Per-food teaspoon weights. A tablespoon is three of these unless tbsp says
// otherwise. Foods not listed get 5g and 15g, which is what the data uses for
// liquids and pastes (tomato puree, soy sauce, harissa, sun-dried paste).
const SPOON: Record<string, { tsp: number; tbsp?: number }> = {
  // data: "1 tbsp oil" is 14 everywhere; "1 tsp sesame oil" is 5.
  olive_oil: { tsp: 5, tbsp: 14 },
  sesame_oil: { tsp: 5, tbsp: 14 },
  chilli_oil: { tsp: 5, tbsp: 14 },
  // data: dried ground spices are 2.5g a tsp ("2 tsp ground cumin" is 5,
  // "3 tbsp smoked paprika" is 22).
  smoked_paprika: { tsp: 2.5 },
  cumin: { tsp: 2.5 },
  ground_coriander: { tsp: 2.5 },
  turmeric: { tsp: 2.5 },
  garam_masala: { tsp: 2.5 },
  allspice: { tsp: 2.5 },
  fennel_seeds: { tsp: 3 },
  chilli_flakes: { tsp: 2.5 },
  // data: "2 tsp tandoori spice" is 6, "1 tsp garlic granules" is 3.
  tandoori_spice: { tsp: 3 },
  garlic_granules: { tsp: 3 },
  fajita_spice: { tsp: 3 },
  // data: "1 tsp dried oregano" is 1; dried leaves weigh next to nothing.
  oregano: { tsp: 1 },
  // data: "1 tbsp honey" is 21, "1 tsp honey" is 7.
  honey: { tsp: 7, tbsp: 21 },
  // data: "1 tsp cornflour" is 3.
  cornflour: { tsp: 3, tbsp: 9 },
  // data: "1 tbsp capers" is 9, "3 tbsp pomegranate seeds" is 36.
  capers: { tsp: 3, tbsp: 9 },
  pomegranate_seeds: { tsp: 4, tbsp: 12 },
  // data: "1 tbsp chopped parsley" is 5.
  fresh_herbs: { tsp: 2, tbsp: 5 },
  // data: cocoa only appears in grams, so this is the usual 2.5g a tsp.
  cocoa: { tsp: 2.5 },
};

// Grams per 240ml cup. Cups only turn up in American recipes; these are the
// common published cup weights, not my data.
const CUP: Record<string, number> = {
  plain_flour: 125,
  self_raising_flour: 125,
  cornflour: 120,
  oats: 90,
  sugar: 200,
  brown_rice_dry: 190,
  risotto_rice: 200,
  couscous_dry: 180,
  red_lentils_dry: 190,
  frozen_peas: 140,
  cheddar: 100,
  parmesan: 90,
  greek_yoghurt: 245,
  greek_yoghurt_0: 245,
  olive_oil: 220,
};
// A cup of any of these is 240ml, and the data counts ml as g.
const LIQUIDS = new Set([
  'chicken_stock', 'vegetable_stock', 'beef_stock', 'passata', 'coconut_milk_light',
  'red_wine', 'red_wine_vinegar', 'white_wine_vinegar', 'cider_vinegar', 'rice_vinegar',
  'balsamic', 'soy_sauce', 'lemon_juice', 'lime_juice', 'mirin',
]);

// Units that are not weights or spoons. default is what I use when the food
// has no entry; null there means I cannot even guess.
const UNITS: Record<string, { default: W | null; foods: Record<string, W> }> = {
  // data: "A pinch of sugar" is 2. A pinch of a spice is less; I guess 0.5.
  pinch: { default: [0.5, false], foods: { sugar: [2, true] } },
  // data: "4 cloves garlic" is 12, so 3g a clove.
  clove: { default: [3, false], foods: { garlic: [3, true] } },
  // data: every tin line in recipes.json. Beans are the drained weight.
  tin: {
    default: [400, false],
    foods: {
      chopped_tomatoes: [400, true],
      coconut_milk_light: [400, true],
      kidney_beans_drained: [240, true],
      chickpeas_drained: [240, true],
      mixed_beans_drained: [240, true],
      butter_beans_drained: [235, true],
      cannellini_drained: [235, true],
      sweetcorn_drained: [260, true],
      tuna_drained: [112, true],
      green_lentils_cooked: [240, false],
    },
  },
  // data: "1 packet precooked brown rice" is 250, "1 sachet fajita spice" 8.
  pack: { default: null, foods: { grain_pouch: [250, true], fajita_spice: [8, true] } },
  sachet: { default: null, foods: { fajita_spice: [8, true], miso_soup_sachet: [20, true] } },
  // data: "2 bunches fresh basil" is 40. A bunch of spring onions is my guess.
  bunch: { default: null, foods: { fresh_herbs: [20, true], spring_onion: [100, false] } },
  // data: herbs 10, spinach 30, frozen spinach 50, cherry tomatoes 100,
  // leaves 15, "2-3 handfuls mushrooms" 150. Anything else I guess at 30.
  handful: {
    default: [30, false],
    foods: {
      fresh_herbs: [10, true],
      spinach_fresh: [30, true],
      frozen_spinach: [50, true],
      cherry_tomatoes: [100, true],
      salad_leaves: [15, true],
      mushrooms: [50, true],
      frozen_peas: [80, false],
    },
  },
  // The data only has "Butter" at 10g in a sandwich, so a knob is a guess.
  knob: { default: [10, false], foods: { butter: [10, false] } },
  // data: "2 slices wholemeal bread" is 80.
  slice: { default: null, foods: { bread_wholemeal: [40, true], ham_sliced: [15, false], cheddar: [20, false] } },
  // data: "Sprig of rosemary" is 3.
  sprig: { default: [3, false], foods: { fresh_herbs: [3, true] } },
  // data: frozen onion bags are 200, leaves 100, raisins 500.
  bag: { default: null, foods: { frozen_onion: [200, true], salad_leaves: [100, true], raisins: [500, true] } },
  // data: "Half a jar of korma paste" is 100.
  jar: { default: null, foods: { korma_paste: [200, true] } },
  // data: garlic cubes 3, stock cubes 10. I give beef cubes the chicken weight.
  cube: {
    default: null,
    foods: { garlic: [3, true], chicken_stock_cube: [10, true], vegetable_stock_cube: [10, true], beef_stock_cube: [10, false] },
  },
  // data: "A squeeze of lemon" is 10.
  squeeze: { default: [10, false], foods: { lemon_juice: [10, true], lime_juice: [10, false] } },
  // data: "A drizzle of honey" is 10. Oil is my guess at half a tbsp.
  drizzle: { default: [7, false], foods: { honey: [10, true], olive_oil: [7, false] } },
  splash: { default: [10, false], foods: {} },
  dash: { default: [5, false], foods: {} },
  // data: "Thumb of fresh ginger" is 15.
  thumb: { default: null, foods: { ginger: [15, true] } },
  // data: a head of broccoli is 350 on the traybake, bok choy 150. Cauliflower
  // is double the "Half a cauliflower" 300.
  head: { default: null, foods: { broccoli: [350, true], bok_choy: [150, true], cauliflower: [600, true] } },
  // data: "1 ball mozzarella" is 125, a dough ball 250.
  ball: { default: null, foods: { mozzarella: [125, true], pizza_dough: [250, true] } },
  // data: "2 celery sticks" is 100.
  stick: { default: null, foods: { celery: [50, true] } },
  // data: "1 scoop (25g) protein powder".
  scoop: { default: null, foods: { protein_powder: [25, true] } },
};

// What one of a counted thing weighs. All from the data unless marked false.
const COUNT: Record<string, W> = {
  egg: [58, true], // "2 eggs" is 116
  pepper: [160, true], // "1 red pepper" is 160
  onion: [150, true], // "1 onion, diced" is 150
  red_onion: [150, true], // "1 red onion, in wedges" is 150
  shallot: [30, true], // "2 banana shallots" is 60
  carrot: [100, true], // "2 carrots" is 200
  celery: [50, true], // "1 celery stick" is 50
  courgette: [200, true], // "1 courgette" is 200
  lemon_juice: [30, true], // "Juice of 1 lemon" is 30
  lime_juice: [30, true], // "2 limes" is 30, "1 lime" is 30
  avocado: [140, true], // "1 ripe avocado" is 140
  cucumber: [300, true], // "1 cucumber" is 300
  banana: [100, true], // "1 ripe banana" is 100
  sweet_potato: [250, true], // "4 sweet potatoes" is 1000
  salmon_fillet: [130, true], // "4 salmon fillets" is 520
  chicken_thigh_boneless: [100, true], // "6 boneless chicken thighs (~600g)"
  chicken_thigh_bonein: [150, true], // "8 bone-in chicken thighs (~1.2kg)"
  chicken_breast: [120, true], // "1 roasted chicken breast" is 120
  chicken_roast_meat: [1200, true], // "2 whole chickens (~1.2kg each)"
  chicken_sausage: [60, true], // "6 chicken sausages" is 360
  garlic: [3, true], // "2 garlic cloves" is 6
  spring_onion: [15, true], // "1 spring onion" is 15
  red_chilli: [40, true], // "1/2 red chilli" is 20
  mushrooms: [20, true], // "4 mushrooms" is 80
  tortilla_wrap: [30, true], // "8 tortilla wraps" is 240
  radish: [10, true], // "10 pink radishes" is 100
  cherry_tomatoes: [15, true], // "10 cherry tomatoes" is 150
  chicken_stock_cube: [10, true], // "1 chicken stock cube" is 10
  vegetable_stock_cube: [10, true],
  beef_stock_cube: [10, false],
  mozzarella: [125, true], // "1 ball mozzarella" is 125
  wholemeal_roll: [60, true], // "6 wholemeal rolls" is 360
  yorkshire_pudding: [20, true], // "8 Yorkshire puddings" is 160
  frozen_gyoza: [20, true], // "6 frozen gyoza" is 120
  anchovies_oil: [3, true], // "4 anchovies" is 12
  sun_dried_tomatoes_oil: [5, true], // "8 sun-dried tomatoes" is 40
  nori: [3, true], // "2 nori sheets" is 6
  bok_choy: [150, true],
  broccoli: [350, true],
  cauliflower: [600, true],
  butternut_squash: [800, true], // "1 butternut squash" is 800
  leek: [150, true], // "1 leek" is 150
  pizza_dough: [250, true], // "1 dough ball" is 250
  grain_pouch: [250, true], // "2 rice pouches" is 500
  // Not in the data as a count, so these are my guesses.
  tomatoes: [85, false],
  baby_potato: [40, false],
  mango: [250, false],
};

// I round like the data: whole grams once it is past 10g, a decimal below.
function tidy(g: number): number {
  return g >= 10 ? Math.round(g) : Math.round(g * 100) / 100;
}

const result = (g: number | null, confident: boolean): GramsResult =>
  ({ grams: g == null ? null : tidy(g), confident: g != null && confident });

export function toGrams(parsed: ParsedLine, foodKey: string | null): GramsResult {
  const q = parsed.quantity;
  if (q == null) return { grams: null, confident: false };
  switch (parsed.unit) {
    case 'g': return result(q, true);
    case 'kg': return result(q * 1000, true);
    // The data treats a millilitre as a gram for every liquid, so I do too.
    case 'ml': return result(q, true);
    case 'l': return result(q * 1000, true);
    case 'oz': return result(q * 28.35, true);
    case 'lb': return result(q * 453.6, true);
    case 'tsp':
    case 'tbsp': {
      const s = foodKey ? SPOON[foodKey] : undefined;
      const tsp = s?.tsp ?? 5;
      const each = parsed.unit === 'tsp' ? tsp : (s?.tbsp ?? (s ? tsp * 3 : 15));
      return result(q * each, foodKey != null);
    }
    case 'cup': {
      if (foodKey && CUP[foodKey] != null) return result(q * CUP[foodKey], true);
      return result(q * 240, foodKey != null && LIQUIDS.has(foodKey));
    }
    case null: {
      // "Zest of 2 lemons" is not the juice of 2 lemons. The data files zest
      // under lemon_juice at 10g whatever the count, so 5g a fruit is my guess.
      if ((foodKey === 'lemon_juice' || foodKey === 'lime_juice') && /\bzest\b/i.test(parsed.name) && !/\bjuice\b/i.test(parsed.name)) {
        return result(q * 5, false);
      }
      const c = foodKey ? COUNT[foodKey] : undefined;
      return c ? result(q * c[0], c[1]) : { grams: null, confident: false };
    }
    default: {
      const u = UNITS[parsed.unit];
      if (!u) return { grams: null, confident: false };
      const w = (foodKey ? u.foods[foodKey] : undefined) ?? u.default;
      return w ? result(q * w[0], w[1] && foodKey != null) : { grams: null, confident: false };
    }
  }
}
