import { weekdayAverageLine } from '@/lib/plan/macros';
import type { Plan } from '@/lib/plan/types';

export function WeekHead({ plan, week }: { plan: Plan; week: string }) {
  const w = plan.rotation.weeks[week];
  return (
    <div className={`week-head week${week}`}>
      <h1>Week {week} <span style={{ fontSize: '.9rem', opacity: .85 }}>{w.theme}</span></h1>
      <p>Average weekday, per adult: <strong>{weekdayAverageLine(plan, week)}</strong></p>
    </div>
  );
}
