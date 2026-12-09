// The data files are hand-edited and diffed, so writes have to look like the
// files already look: two-space indent and a trailing newline.
export const serialize = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`;

// foods.json and products.json write 0.0 where JSON.stringify would write 0,
// so I never re-serialise them. A new food is added as text before the final
// brace, and every existing byte stays as it was.
export function appendEntry(text: string, key: string, value: unknown): string {
  if (value === undefined) throw new Error(`No value for ${key}`);
  const obj: unknown = JSON.parse(text);
  if (typeof obj !== 'object' || obj === null || Array.isArray(obj)) throw new Error('Expected a JSON object');
  // Appending a key that is already there would leave two of it in the file,
  // and the later one would silently win.
  if (Object.hasOwn(obj, key)) throw new Error(`${key} is already there`);
  const body = text.replace(/\s*\}\s*$/, '');
  const entry = JSON.stringify({ [key]: value }, null, 2).slice(2, -2);
  const comma = /\{\s*$/.test(body) ? '' : ',';
  const out = `${body}${comma}\n${entry}\n}\n`;
  JSON.parse(out); // never write a file I can't read back
  return out;
}

// Commits the app makes use the same subject rules as my commit-msg hook: one
// line, at most 72. I count code points so an emoji in a name is never cut in
// half.
export function commitSubject(s: string): string {
  const chars = Array.from(s.replace(/\s+/g, ' ').trim());
  return chars.length <= 72 ? chars.join('') : `${chars.slice(0, 69).join('')}...`;
}
