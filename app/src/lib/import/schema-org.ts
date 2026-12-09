// Pulls a recipe out of a web page's schema.org JSON-LD. Nearly every recipe
// site publishes it for Google, so I read that rather than scraping each site's
// markup. No JSON-LD recipe means null, and the page falls back to paste.

export interface SchemaRecipe {
  name: string;
  serves: number | null;
  ingredients: string[];
  method: string[];
  source: string | null;
}

type Json = unknown;
type Obj = Record<string, Json>;

const isObj = (v: Json): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

const NAMED: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '-', mdash: '-', minus: '-',
  hellip: '...', lsquo: "'", rsquo: "'", sbquo: "'", ldquo: '"', rdquo: '"', bdquo: '"', prime: "'",
  frac12: '\u{bd}', frac14: '\u{bc}', frac34: '\u{be}', frasl: '/', deg: '\u{b0}', times: 'x',
  pound: '\u{a3}', euro: '\u{20ac}', copy: '(c)', reg: '(R)', trade: '(TM)', middot: '\u{b7}', bull: '\u{2022}',
  shy: '', eacute: '\u{e9}', egrave: '\u{e8}', ecirc: '\u{ea}', euml: '\u{eb}', aacute: '\u{e1}',
  agrave: '\u{e0}', acirc: '\u{e2}', auml: '\u{e4}', iacute: '\u{ed}', iuml: '\u{ef}', oacute: '\u{f3}',
  ocirc: '\u{f4}', ouml: '\u{f6}', uacute: '\u{fa}', uuml: '\u{fc}', ccedil: '\u{e7}', ntilde: '\u{f1}',
};

export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]*);/gi, (m, body: string) => {
    if (body[0] === '#') {
      const n = body[1] === 'x' || body[1] === 'X' ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
      if (!Number.isFinite(n) || n <= 0 || n > 0x10ffff || (n >= 0xd800 && n <= 0xdfff)) return m;
      // Dashes go to ASCII here so the line parser sees the same text whether
      // the site escaped them or not.
      if ((n >= 0x2010 && n <= 0x2015) || n === 0x2212) return '-';
      return String.fromCodePoint(n);
    }
    return NAMED[body.toLowerCase()] ?? NAMED[body] ?? m;
  });
}

const TAG = /<\/?[a-z][^>]*>/gi;

// Twice, because some sites escape their HTML inside the JSON ("&lt;p&gt;").
export function cleanText(s: string): string {
  return decodeEntities(decodeEntities(s.replace(TAG, ' ')).replace(TAG, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

function isRecipe(node: Obj): boolean {
  const t = node['@type'];
  const types = Array.isArray(t) ? t : [t];
  return types.some((x) => typeof x === 'string' && x.replace(/^(?:https?:\/\/schema\.org\/|schema:)/i, '') === 'Recipe');
}

function findRecipe(node: Json, depth: number): Obj | null {
  if (depth > 10) return null;
  if (Array.isArray(node)) {
    for (const n of node) {
      const r = findRecipe(n, depth + 1);
      if (r) return r;
    }
    return null;
  }
  if (!isObj(node)) return null;
  if (isRecipe(node)) return node;
  for (const v of Object.values(node)) {
    if (typeof v === 'object' && v !== null) {
      const r = findRecipe(v, depth + 1);
      if (r) return r;
    }
  }
  return null;
}

function parseJsonLd(text: string): Json | undefined {
  const body = text.trim().replace(/^<!--/, '').replace(/-->$/, '').replace(/^\/\/\s*<!\[CDATA\[/, '').replace(/\/\/\s*\]\]>$/, '').trim();
  try {
    return JSON.parse(body);
  } catch {
    // Raw newlines and tabs inside strings are the usual breakage.
    try {
      return JSON.parse(body.replace(/[\u{0}-\u{1f}]+/gu, ' '));
    } catch {
      return undefined;
    }
  }
}

function asText(v: Json): string {
  if (typeof v === 'string') return cleanText(v);
  if (typeof v === 'number') return String(v);
  if (Array.isArray(v)) return v.length ? asText(v[0]) : '';
  if (isObj(v)) return asText(v['@value'] ?? v.text ?? v.name ?? '');
  return '';
}

export function parseServes(v: Json): number | null {
  if (typeof v === 'number') return Number.isFinite(v) && v > 0 ? Math.round(v) : null;
  if (typeof v === 'string') {
    const m = cleanText(v).match(/\d+/);
    const n = m ? Number(m[0]) : 0;
    return n > 0 ? n : null;
  }
  if (Array.isArray(v)) {
    for (const x of v) {
      const n = parseServes(x);
      if (n != null) return n;
    }
  }
  if (isObj(v)) return parseServes(v['@value'] ?? v.value ?? null);
  return null;
}

function splitHtmlSteps(s: string): string[] {
  return s
    .split(/<\/?(?:p|li|br|ol|ul|div)\b[^>]*>|\r?\n+/i)
    .map(cleanText)
    .filter(Boolean);
}

function steps(v: Json, depth = 0): string[] {
  if (depth > 6 || v == null) return [];
  if (typeof v === 'string') return splitHtmlSteps(v);
  if (Array.isArray(v)) return v.flatMap((x) => steps(x, depth + 1));
  if (!isObj(v)) return [];
  // HowToSection and ItemList hold their steps in itemListElement; I drop the
  // section's own name and keep its steps in order.
  if (v.itemListElement != null) return steps(v.itemListElement, depth + 1);
  const text = v.text ?? v.name ?? v.description;
  return typeof text === 'string' ? splitHtmlSteps(text) : [];
}

function ingredientList(v: Json): string[] {
  if (typeof v === 'string') return v.split(/\r?\n+/).map(cleanText).filter(Boolean);
  if (Array.isArray(v)) return v.flatMap((x) => (typeof x === 'string' ? [cleanText(x)] : isObj(x) ? [asText(x)] : [])).filter(Boolean);
  return [];
}

export function extractRecipeFromHtml(html: string, url?: string): SchemaRecipe | null {
  const re = /<script\b[^>]*\btype\s*=\s*["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script\s*>/gi;
  for (const m of html.matchAll(re)) {
    const json = parseJsonLd(m[1]);
    if (json === undefined) continue;
    const r = findRecipe(json, 0);
    if (!r) continue;
    const own = typeof r.url === 'string' ? r.url : isObj(r.mainEntityOfPage) ? r.mainEntityOfPage['@id'] : r.mainEntityOfPage;
    return {
      name: asText(r.name),
      serves: parseServes(r.recipeYield ?? r.yield ?? null),
      ingredients: ingredientList(r.recipeIngredient ?? r.ingredients),
      method: steps(r.recipeInstructions),
      source: url ?? (typeof own === 'string' && own ? own : null),
    };
  }
  return null;
}
