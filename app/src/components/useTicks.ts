'use client';

import { useMemo, useSyncExternalStore } from 'react';
import { parseTicks, ticksKey, toggleTick } from '@/lib/ticks';

// Every BasketItem and the progress line read the same localStorage key, so I
// fire an event on each change that they all listen for. The server renders
// no ticks, and the phone's ticks appear straight after hydration.
const EVENT = 'fd-ticks';

const storage = () => { try { return window.localStorage; } catch { return null; } };

// I treat a storage that throws on read like an empty one, so the page still
// renders with no ticks.
function read(key: string): string | null {
  try { return storage()?.getItem(key) ?? null; } catch { return null; }
}

function subscribe(cb: () => void) {
  window.addEventListener(EVENT, cb);
  window.addEventListener('storage', cb);
  return () => { window.removeEventListener(EVENT, cb); window.removeEventListener('storage', cb); };
}

export function useTicks(week: string, cycle: number) {
  const key = ticksKey(week, cycle);
  const raw = useSyncExternalStore(subscribe, () => read(key), () => null);
  const ticks = useMemo(() => parseTicks(raw), [raw]);
  const save = (next: string | null) => {
    const s = storage();
    if (!s) return;
    // If the phone's storage is full or blocked, I leave the tick as it was
    // rather than throw out of a tap.
    try {
      if (next === null) s.removeItem(key); else s.setItem(key, next);
    } catch {
      return;
    }
    window.dispatchEvent(new Event(EVENT));
  };
  return {
    ticks,
    toggle: (food: string) => save(toggleTick(read(key), food)),
    clear: () => save(null),
  };
}
