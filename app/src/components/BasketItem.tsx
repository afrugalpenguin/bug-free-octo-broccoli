'use client';

import { useOptimistic, useTransition } from 'react';
import { tickAction } from '@/app/actions';

// A tick shows straight away and saves in the background, because a shop is
// a run of quick taps. It is still a plain form, so it works with JS off.
export function BasketItem({ week, cycle, food, qty, label, note, uses, ticked }: {
  week: string; cycle: number; food: string; qty: string; label: string;
  note: string | null; uses: string[]; ticked: boolean;
}) {
  const [on, setOn] = useOptimistic(ticked);
  const [, start] = useTransition();
  return (
    <li className={`basket-item${on ? ' done' : ''}`}>
      <form action={f => start(async () => { setOn(!on); await tickAction(f); })}>
        <input type="hidden" name="week" value={week} />
        <input type="hidden" name="cycle" value={cycle} />
        <input type="hidden" name="food" value={food} />
        <input type="hidden" name="on" value={on ? '0' : '1'} />
        <button className="tick" aria-pressed={on} aria-label={`${on ? 'Untick' : 'Tick'} ${label}`}>{on ? '✓' : ''}</button>
        <span className="qty">{qty}</span> <span className="food">{label}</span>
      </form>
      {note && <p className="stock-note">{note}</p>}
      <div className="uses">{uses.map((u, i) => <div key={i}>{u}</div>)}</div>
    </li>
  );
}
