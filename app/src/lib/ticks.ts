// I keep basket ticks in the phone's localStorage, one list per week and
// cycle. They are quick taps in a shop, often with no signal, so they never
// leave the phone. Anything can end up in localStorage, so I parse it without
// ever throwing and drop whatever isn't a string.

export const ticksKey = (week: string, cycle: number) => `fd-ticks:${week}:${cycle}`;

export function parseTicks(raw: string | null): Set<string> {
  try {
    const v = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
  } catch {
    return new Set();
  }
}

export function toggleTick(raw: string | null, food: string): string {
  const s = parseTicks(raw);
  if (s.has(food)) s.delete(food); else s.add(food);
  return JSON.stringify([...s]);
}
