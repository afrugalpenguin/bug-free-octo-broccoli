// Next hands a page ?q=a&q=b as ['a', 'b'], whatever type I give
// searchParams. I take the first one, so a doubled param in a link can't
// crash a page that expects a string.
export type SearchParams = Record<string, string | string[] | undefined>;

export function oneParam(v: string | string[] | undefined): string | undefined {
  const first = Array.isArray(v) ? v[0] : v;
  return typeof first === 'string' ? first : undefined;
}
