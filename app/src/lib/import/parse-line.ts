// Turns one ingredient line, typed or pasted from anywhere, into a quantity,
// a unit, a name and a note. I keep this purely textual: it knows nothing about
// the food table, so grams.ts and match-food.ts can be tested on their own.

export interface ParsedLine {
  raw: string;
  quantity: number | null;
  unit: string | null;
  name: string;
  note: string | null;
}

const VULGAR: Record<string, string> = {
  '\u{bc}': '1/4', '\u{bd}': '1/2', '\u{be}': '3/4',
  '\u{2150}': '1/7', '\u{2151}': '1/9', '\u{2152}': '1/10',
  '\u{2153}': '1/3', '\u{2154}': '2/3', '\u{2155}': '1/5', '\u{2156}': '2/5',
  '\u{2157}': '3/5', '\u{2158}': '4/5', '\u{2159}': '1/6', '\u{215a}': '5/6',
  '\u{215b}': '1/8', '\u{215c}': '3/8', '\u{215d}': '5/8', '\u{215e}': '7/8',
};

// I write recipes in plain ASCII, so pasted unicode fractions, dashes and
// curly quotes become the forms the data already uses ("1/2", "-").
export function normaliseText(s: string): string {
  return s
    .replace(/[\u{bc}-\u{be}\u{2150}-\u{215e}]/gu, (c) => ` ${VULGAR[c] ?? c}`)
    .replace(/\u{2044}/gu, '/')
    .replace(/[\u{2010}-\u{2015}\u{2212}]/gu, '-')
    .replace(/[\u{a0}\u{2009}\u{202f}]/gu, ' ')
    .replace(/[\u{2018}\u{2019}]/gu, "'")
    .replace(/[\u{201c}\u{201d}]/gu, '"')
    .replace(/\s+/g, ' ')
    .trim();
}

// Bullets, dashes, ticks and emoji bullets from Instagram captions. A numbered
// "1. 200g flour" only loses its number when a quantity follows it.
const LEADING_PICTO = /^[\p{Extended_Pictographic}\u{fe0f}\u{200d}\s]+/u;
const LEADING_BULLETS = /^(?:[-*+>~\u{2022}\u{2023}\u{25aa}\u{25cf}\u{25e6}\u{2043}\u{b7}\u{2219}]+\s*)+/u;

export function stripBullet(s: string): string {
  return s
    .replace(LEADING_PICTO, '')
    .replace(LEADING_BULLETS, '')
    .replace(/^\d+[.)]\s+(?=\d)/, '')
    .trim();
}

// The display string I store: same words, ASCII fractions, no bullet.
export function cleanLine(line: string): string {
  return stripBullet(normaliseText(line)).replace(/\s+([,;:])/g, '$1').trim();
}

const UNIT_ALIASES: Record<string, string[]> = {
  g: ['g', 'gr', 'grs', 'gram', 'grams', 'gramme', 'grammes'],
  kg: ['kg', 'kgs', 'kilo', 'kilos', 'kilogram', 'kilograms', 'kilogramme', 'kilogrammes'],
  ml: ['ml', 'mls', 'millilitre', 'millilitres', 'milliliter', 'milliliters'],
  l: ['l', 'ltr', 'ltrs', 'litre', 'litres', 'liter', 'liters'],
  tsp: ['tsp', 'tsps', 'teaspoon', 'teaspoons', 'teaspoonful', 'teaspoonfuls'],
  tbsp: ['tbsp', 'tbsps', 'tbs', 'tbl', 'tbls', 'tablespoon', 'tablespoons', 'tablespoonful', 'tablespoonfuls', 'spoonful', 'spoonfuls'],
  cup: ['cup', 'cups'],
  oz: ['oz', 'ozs', 'ounce', 'ounces'],
  lb: ['lb', 'lbs', 'pound', 'pounds'],
  pinch: ['pinch', 'pinches'],
  clove: ['clove', 'cloves'],
  tin: ['tin', 'tins', 'can', 'cans'],
  pack: ['pack', 'packs', 'packet', 'packets'],
  bunch: ['bunch', 'bunches'],
  handful: ['handful', 'handfuls'],
  knob: ['knob', 'knobs'],
  slice: ['slice', 'slices'],
  sprig: ['sprig', 'sprigs'],
  bag: ['bag', 'bags'],
  jar: ['jar', 'jars'],
  cube: ['cube', 'cubes'],
  sachet: ['sachet', 'sachets'],
  squeeze: ['squeeze', 'squeezes'],
  drizzle: ['drizzle', 'drizzles'],
  splash: ['splash', 'splashes'],
  dash: ['dash', 'dashes'],
  thumb: ['thumb', 'thumbs'],
  head: ['head', 'heads'],
  ball: ['ball', 'balls'],
  stick: ['stick', 'sticks'],
  scoop: ['scoop', 'scoops'],
};

const ALIAS_TO_UNIT = new Map<string, string>();
for (const [unit, aliases] of Object.entries(UNIT_ALIASES)) for (const a of aliases) ALIAS_TO_UNIT.set(a, unit);
const UNIT_ALT = [...ALIAS_TO_UNIT.keys()].sort((a, b) => b.length - a.length).join('|');

export const METRIC_UNITS = new Set(['g', 'kg', 'ml', 'l', 'oz', 'lb']);

const NUM = '(?:\\d+\\s+\\d+/\\d+|\\d+/\\d+|\\d+(?:\\.\\d+)?|\\.\\d+)';
const SIZE = '(?:heaped|heaping|level|rounded|scant|generous|large|small|big|good|medium)';

const NUM_RE = new RegExp(`^(${NUM})`);
const RANGE_RE = new RegExp(`^\\s*(?:-|to|or)\\s*(${NUM})`, 'i');
const TIMES_RE = new RegExp(`^\\s*x\\s*(${NUM})`, 'i');
const UNIT_RE = new RegExp(`^\\s*(?:${SIZE}\\s+)?(${UNIT_ALT})(?![a-z])\\.?\\s*`, 'i');
const LEAD_UNIT_RE = new RegExp(`^(?:a\\s+|an\\s+)?(?:${SIZE}\\s+)?(${UNIT_ALT})\\s+of\\s+`, 'i');
// "400g/14oz can" - I keep the first unit and drop the conversion.
const DUAL_RE = /^\s*\/\s*\d+(?:\.\d+)?\s*(?:fl\s*)?(?:oz|lb|lbs|g|kg|ml|l|cups?)\b(?:\s*\d+(?:\.\d+)?\s*oz\b)?\s*/i;
const CONTAINER_RE = /^(?:tins?|cans?|packs?|packets?|jars?|bags?|pots?|tubs?|bottles?|cartons?|pouch(?:es)?|sachets?|blocks?|bars?|balls?)\b\s*(?:of\s+)?/i;
const PAREN_WEIGHT_RE = new RegExp(
  `^\\s*(?:~|about|approx\\.?|approximately|roughly|around|c\\.)?\\s*(${NUM})\\s*(g|kg|ml|l|oz|lb)\\b(.*)$`, 'i');
const JUICE_RE = /^(?:the\s+)?(zest\s+and\s+juice|juice\s+and\s+zest|grated\s+zest|juice|zest)\s+of\s+/i;
const TRAILING_NOTE_RE = /\s+(to taste|to serve|for serving|to garnish|for garnish|optional)\s*$/i;

// "few" is a guess; I would rather have a number to correct than none.
const WORD_NUMS: [RegExp, number][] = [
  [/^(?:a\s+)?couple\s+(?:of\s+)?/i, 2],
  [/^a\s+few\s+/i, 3],
  [/^(?:a\s+)?half\s+(?:of\s+)?(?:an?\s+)?/i, 0.5],
  [/^(?:a\s+)?quarter\s+(?:of\s+)?(?:an?\s+)?/i, 0.25],
  [/^(?:a\s+)?dozen\s+/i, 12],
];
const WORD_COUNTS: Record<string, number> = {
  a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6,
  seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
};
const WORD_COUNT_RE = new RegExp(`^(${Object.keys(WORD_COUNTS).join('|')})\\s+`, 'i');

function parseNum(s: string): number | null {
  const t = s.trim();
  const mixed = t.match(/^(\d+)\s+(\d+)\/(\d+)$/);
  if (mixed) return Number(mixed[3]) ? Number(mixed[1]) + Number(mixed[2]) / Number(mixed[3]) : null;
  const frac = t.match(/^(\d+)\/(\d+)$/);
  if (frac) return Number(frac[2]) ? Number(frac[1]) / Number(frac[2]) : null;
  const n = parseFloat(t);
  return Number.isFinite(n) ? n : null;
}

const round = (n: number) => Math.round(n * 1000) / 1000;

interface ParenWeight { q: number; unit: string; each: boolean }

export function parseIngredientLine(line: string): ParsedLine {
  const raw = line;
  let s = stripBullet(normaliseText(line));
  const notes: string[] = [];

  // A weight in brackets, "2 bags (400g)", is usually the number I want, so I
  // keep it aside; any other bracket is a note.
  let parenWeight: ParenWeight | null = null as ParenWeight | null;
  s = s.replace(/\(([^()]*)\)/g, (_m, inner: string) => {
    const w = inner.match(PAREN_WEIGHT_RE);
    const q = w ? parseNum(w[1]) : null;
    if (w && q != null && !parenWeight) {
      parenWeight = { q, unit: w[2].toLowerCase(), each: /\beach\b/i.test(w[3]) };
    } else if (inner.trim()) {
      notes.push(inner.trim());
    }
    return ' ';
  }).replace(/\s+/g, ' ').trim();

  let part: string | null = null;
  const juice = s.match(JUICE_RE);
  if (juice) {
    part = /juice/i.test(juice[1]) ? 'juice' : 'zest';
    s = s.slice(juice[0].length);
  }

  let quantity: number | null = null;
  let unit: string | null = null;

  const num = s.match(NUM_RE);
  if (num) {
    quantity = parseNum(num[1]);
    s = s.slice(num[0].length);
    // "1-2" or "3 to 4": I take the upper bound, so the basket never runs short.
    const range = s.match(RANGE_RE);
    if (range) {
      const hi = parseNum(range[1]);
      if (hi != null) quantity = hi;
      s = s.slice(range[0].length);
    }
    const times = s.match(TIMES_RE);
    if (times) {
      const per = parseNum(times[1]);
      s = s.slice(times[0].length);
      if (per != null && quantity != null) quantity *= per;
    }
  } else {
    let matched = false;
    for (const [re, n] of WORD_NUMS) {
      const m = s.match(re);
      if (m) { quantity = n; s = s.slice(m[0].length); matched = true; break; }
    }
    if (!matched) {
      const lead = s.match(LEAD_UNIT_RE);
      if (lead) {
        // "Handful of basil", "Pinch of salt": one of whatever the unit is.
        quantity = 1;
        unit = ALIAS_TO_UNIT.get(lead[1].toLowerCase()) ?? null;
        s = s.slice(lead[0].length);
      } else {
        const w = s.match(WORD_COUNT_RE);
        if (w) { quantity = WORD_COUNTS[w[1].toLowerCase()]; s = s.slice(w[0].length); }
      }
    }
  }

  if (quantity != null && unit == null) {
    const u = s.match(UNIT_RE);
    if (u) {
      unit = ALIAS_TO_UNIT.get(u[1].toLowerCase()) ?? null;
      s = s.slice(u[0].length);
      const dual = s.match(DUAL_RE);
      if (dual) s = s.slice(dual[0].length);
      if (unit && METRIC_UNITS.has(unit)) s = s.replace(CONTAINER_RE, '');
      s = s.replace(/^of\s+/i, '');
    }
  }

  if (parenWeight) {
    const pw: ParenWeight = parenWeight;
    if (unit == null || !METRIC_UNITS.has(unit)) {
      quantity = pw.each ? pw.q * (quantity ?? 1) : pw.q;
      unit = pw.unit;
    } else {
      notes.unshift(`${pw.q}${pw.unit}${pw.each ? ' each' : ''}`);
    }
  }

  let name = s;
  const comma = name.indexOf(',');
  const dash = name.indexOf(' - ');
  const cut = comma >= 0 && (dash < 0 || comma < dash) ? comma : dash;
  if (cut >= 0) {
    const rest = name.slice(cut + (cut === comma ? 1 : 3)).trim();
    if (rest) notes.unshift(rest);
    name = name.slice(0, cut);
  }
  const trailing = name.match(TRAILING_NOTE_RE);
  if (trailing) {
    notes.push(trailing[1]);
    name = name.slice(0, trailing.index);
  }
  name = name.replace(/[\s.;:]+$/, '').replace(/\s+/g, ' ').trim();

  // "2 garlic cloves": I move the clove into the unit so the name is the food.
  if (unit == null && quantity != null && /\bcloves?\b/i.test(name) && name.split(' ').length > 1) {
    unit = 'clove';
    name = name.replace(/\s*\bcloves?\b\s*/i, ' ').trim();
  }
  if (part) name = `${name} ${part}`.trim();

  return {
    raw,
    quantity: quantity == null ? null : round(quantity),
    unit,
    name,
    note: notes.length ? notes.join('; ') : null,
  };
}
