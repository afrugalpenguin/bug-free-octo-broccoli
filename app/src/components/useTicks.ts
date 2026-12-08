'use client';

import { useMemo, useSyncExternalStore } from 'react';
import { parseTicks, ticksKey, toggleTick } from '@/lib/ticks';

// Every BasketItem and the progress line read the same localStorage key, so I
// fire an event on each change that they all listen for. The server renders
// no ticks, and the phone's ticks appear straight after hydration.
const EVENT = 'fd-ticks';

const storage = () => { try { return window.localStorage; } catch { return null; } };

function subscribe(cb: () => void) {
  window.addEventListener(EVENT, cb);
  window.addEventListener('storage', cb);
  return () => { window.removeEventListener(EVENT, cb); window.removeEventListener('storage', cb); };
}

export function useTicks(week: string, cycle: number) {
  const key = ticksKey(week, cycle);
  const raw = useSyncExternalStore(subscribe, () => storage()?.getItem(key) ?? null, () => null);
  const ticks = useMemo(() => parseTicks(raw), [raw]);
  const save = (next: string | null) => {
    const s = storage();
    if (!s) return;
    if (next === null) s.removeItem(key); else s.setItem(key, next);
    window.dispatchEvent(new Event(EVENT));
  };
  return {
    ticks,
    toggle: (food: string) => save(toggleTick(storage()?.getItem(key) ?? null, food)),
    clear: () => save(null),
  };
}
