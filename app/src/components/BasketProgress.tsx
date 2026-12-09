'use client';

import { useTicks } from './useTicks';

export function BasketProgress({ week, cycle, foods }: { week: string; cycle: number; foods: string[] }) {
  const { ticks, clear } = useTicks(week, cycle);
  const done = foods.filter(f => ticks.has(f)).length;
  return (
    <div className="row" style={{ justifyContent: 'space-between', marginBottom: '.8rem' }}>
      <span className="muted small">{done} of {foods.length} ticked on this phone</span>
      {done > 0 && (
        <button type="button" className="btn quiet small"
          onClick={() => { if (window.confirm(`Clear every tick for week ${week}, cycle ${cycle} on this phone?`)) clear(); }}>
          Clear ticks
        </button>
      )}
    </div>
  );
}
