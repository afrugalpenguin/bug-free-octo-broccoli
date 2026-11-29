// Splits a pasted recipe (an Instagram caption, a WhatsApp message, something
// I typed) into name, serves, ingredients and method. Headings win when the
// text has them; otherwise I guess line by line, and the import screen lets me
// move a line that landed in the wrong list.

import { normaliseText, parseIngredientLine, stripBullet } from './parse-line';

export interface PastedRecipe {
  name: string;
  serves: number | null;
  ingredients: string[];
  method: string[];
}

const PICTO = /[\p{Extended_Pictographic}\u{fe0f}\u{200d}]/gu;

// Markdown and caption decoration around a heading: "## Method", "**Ingredients:**".
const undecorate = (s: string) => s.replace(PICTO, '').replace(/^[#*_\s]+|[*_\s]+$/g, '').trim();

const ING_HEAD = /^(?:ingredients?|what you(?:'ll| will) need|you(?:'ll| will) need|shopping list)\s*(?::\s*(.*))?$/i;
const METHOD_HEAD = /^(?:method|instructions?|directions?|steps|preparation|how to (?:make|cook)(?: it)?|to make)\s*(?::\s*(.*))?$/i;
const SERVES_RE = /\b(?:serves|feeds|makes|yields?|servings?|portions?)\s*:?\s*(?:about\s+)?(\d+)/i;
const SERVES_AFTER_RE = /\b(\d+)\s*(?:servings|portions|people)\b/i;
const STEP_RE = /^(?:step\s*\d+\s*[.):-]?\s*|\d+\s*[.):]\s+(?=\D))/i;
const HASHTAGS_ONLY = /^(?:#[\w-]+[\s,.]*)+$/;
const URL_ONLY = /^(?:https?:\/\/|www\.)\S+$/i;
const SUBHEAD = /^(?:for the\b.*|[^.]{1,40}:)$/i;

function serves(line: string): number | null {
  const m = line.match(SERVES_RE) ?? line.match(SERVES_AFTER_RE);
  return m ? Number(m[1]) || null : null;
}

function looksLikeIngredient(line: string): boolean {
  if (line.length > 100 || STEP_RE.test(line)) return false;
  return parseIngredientLine(line).quantity != null;
}

const cleanStep = (s: string) => stripBullet(s.replace(STEP_RE, '')).trim();
const cleanIngredient = (s: string) => stripBullet(s).trim();

export function parsePastedRecipe(text: string): PastedRecipe {
  const lines = text
    .split(/\r?\n/)
    .map((l) => normaliseText(l))
    .filter((l) => l && !HASHTAGS_ONLY.test(l) && !URL_ONLY.test(l));

  let name = '';
  let servesN: number | null = null;
  const ingredients: string[] = [];
  const method: string[] = [];
  const hasHeadings = lines.some((l) => ING_HEAD.test(undecorate(l)) || METHOD_HEAD.test(undecorate(l)));
  let section: 'none' | 'ingredients' | 'method' = 'none';

  for (const line of lines) {
    const bare = undecorate(line);
    const ing = bare.match(ING_HEAD);
    const meth = bare.match(METHOD_HEAD);
    if (ing || meth) {
      section = ing ? 'ingredients' : 'method';
      const rest = (ing ?? meth)?.[1]?.trim();
      if (rest && ing) ingredients.push(cleanIngredient(rest));
      else if (rest) method.push(cleanStep(rest));
      continue;
    }

    const s = serves(line);
    if (s != null && servesN == null && section !== 'ingredients') {
      servesN = s;
      // A line that is only "Serves 4" carries nothing else worth keeping.
      if (line.length <= 40) continue;
    }

    if (!name && section === 'none' && bare.length <= 80 && !looksLikeIngredient(line) && !STEP_RE.test(line)) {
      name = bare.replace(/[\s:.!,;-]+$/, '').trim();
      if (name) continue;
    }

    if (section === 'ingredients') {
      if (STEP_RE.test(line) || (line.length > 100 && !looksLikeIngredient(line))) {
        // The caption skipped its method heading and went straight into steps.
        section = 'method';
        method.push(cleanStep(line));
      } else if (!SUBHEAD.test(bare) || looksLikeIngredient(line)) {
        ingredients.push(cleanIngredient(line));
      }
      continue;
    }
    if (section === 'method') {
      method.push(cleanStep(line));
      continue;
    }

    // No heading above this line, so I guess.
    if (STEP_RE.test(line)) {
      method.push(cleanStep(line));
    } else if (looksLikeIngredient(line)) {
      ingredients.push(cleanIngredient(line));
    } else if (hasHeadings) {
      // Text before the first heading is the blurb, not the recipe.
      continue;
    } else if (line.length > 60 || /[.!?]$/.test(line)) {
      method.push(cleanStep(line));
    } else if (!method.length && line.length <= 50) {
      // Short lines among the ingredients, like "Salt and pepper".
      ingredients.push(cleanIngredient(line));
    } else {
      method.push(cleanStep(line));
    }
  }

  return { name, serves: servesN, ingredients: ingredients.filter(Boolean), method: method.filter(Boolean) };
}
