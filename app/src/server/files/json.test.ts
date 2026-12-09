import { execSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { appendEntry, commitSubject, serialize } from './json';

const committed = (f: string) => execSync(`git show HEAD:data/${f}`, { encoding: 'utf8' });

describe('serialize', () => {
  it.each(['recipes.json', 'rotation.json', 'scaffold.json'])('round-trips %s byte for byte', f => {
    const text = committed(f);
    expect(serialize(JSON.parse(text))).toBe(text);
  });
});

describe('appendEntry', () => {
  it('adds an entry to products.json without touching a byte of the rest', () => {
    const text = committed('products.json');
    const out = appendEntry(text, 'oat_milk', { per_100g: { kcal: 46, protein: 1, carbs: 6.7, fat: 1.5, fibre: 0.8 } });
    const kept = text.replace(/\s*\}\s*$/, '');
    expect(out.startsWith(kept)).toBe(true);
    expect(JSON.parse(out)).toEqual({ ...JSON.parse(text), oat_milk: { per_100g: { kcal: 46, protein: 1, carbs: 6.7, fat: 1.5, fibre: 0.8 } } });
    expect(out.endsWith('\n}\n')).toBe(true);
  });

  it('works on an empty object', () => {
    expect(JSON.parse(appendEntry('{}\n', 'a', 1))).toEqual({ a: 1 });
  });

  it('refuses text that is not an object', () => {
    expect(() => appendEntry('[]\n', 'a', 1)).toThrow();
  });

  it('refuses a key that is already there', () => {
    expect(() => appendEntry('{\n  "a": 1\n}\n', 'a', 2)).toThrow();
  });

  it('refuses an undefined value', () => {
    expect(() => appendEntry('{}\n', 'a', undefined)).toThrow();
  });
});

describe('commitSubject', () => {
  it('keeps short subjects and cuts long ones to 72', () => {
    expect(commitSubject('feat(swaps): week 1 tue to chilli')).toBe('feat(swaps): week 1 tue to chilli');
    const long = commitSubject(`feat(recipes): add ${'x'.repeat(100)}`);
    expect(long.length).toBe(72);
    expect(long.endsWith('...')).toBe(true);
  });

  it('collapses whitespace so a pasted name stays on one line', () => {
    expect(commitSubject('  feat(recipes):  add\n  chilli\t ')).toBe('feat(recipes): add chilli');
  });

  it('never cuts an emoji in half', () => {
    const head = `feat(x): ${'a'.repeat(59)}`; // 68 code points
    const long = commitSubject(`${head}${'\u{1F336}'.repeat(10)}`);
    expect(long).toBe(`${head}\u{1F336}...`);
    expect(Array.from(long)).toHaveLength(72);
  });
});
