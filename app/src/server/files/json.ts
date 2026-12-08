// The data files are hand-edited and diffed, so writes have to look like the
// files already look: two-space indent and a trailing newline.
export const serialize = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`;

// foods.json and products.json write 0.0 where JSON.stringify would write 0,
// so I never re-serialise them. A new food is added as text before the final
// brace, and every existing byte stays as it was.
export function appendEntry(text: string, key: string, value: unknown): string {
  if (!/^\s*\{/.test(text)) throw new Error('Expected a JSON object');
  const body = text.replace(/\s*\}\s*$/, '');
  if (body === text) throw new Error('Expected a JSON object');
  const entry = JSON.stringify({ [key]: value }, null, 2).slice(2, -2);
  const comma = /\{\s*$/.test(body) ? '' : ',';
  const out = `${body}${comma}\n${entry}\n}\n`;
  JSON.parse(out); // never write a file I can't read back
  return out;
}

// Commits the app makes use the same subject rules as my commit-msg hook.
export const commitSubject = (s: string) => (s.length <= 72 ? s : `${s.slice(0, 69)}...`);
