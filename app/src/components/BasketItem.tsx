'use client';

import { useTicks } from './useTicks';

// A tick is saved on this phone straight away, so it works with no signal.
export function BasketItem({ week, cycle, food, qty, label, note, uses }: {
  week: string; cycle: number; food: string; qty: string; label: string;
  note: string | null; uses: string[];
}) {
  const { ticks, toggle } = useTicks(week, cycle);
  const on = ticks.has(food);
  return (
    <li className={`basket-item${on ? ' done' : ''}`}>
      <div className="tick-row">
        <button type="button" className="tick" aria-pressed={on} aria-label={`${on ? 'Untick' : 'Tick'} ${label}`}
          onClick={() => toggle(food)}>{on ? '✓' : ''}</button>
        <span className="qty">{qty}</span> <span className="food">{label}</span>
      </div>
      {note && <p className="stock-note">{note}</p>}
      <div className="uses">{uses.map((u, i) => <div key={i}>{u}</div>)}</div>
    </li>
  );
}
