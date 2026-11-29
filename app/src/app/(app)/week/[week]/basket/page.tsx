import { notFound } from 'next/navigation';
import { clearTicksAction } from '@/app/actions';
import { BasketItem } from '@/components/BasketItem';
import { ConfirmButton } from '@/components/ConfirmButton';
import { WeekHead } from '@/components/WeekHead';
import { CyclePills, WeekTabs } from '@/components/WeekTabs';
import { basketByAisle } from '@/lib/plan/basket';
import { pageContext, parseCycle, parseWeek } from '@/server/context';
import { listTicks } from '@/server/store';
import { shortfalls } from '@/lib/plan/shortfall';

export default async function Basket({ params, searchParams }: {
  params: Promise<{ week: string }>; searchParams: Promise<{ cycle?: string }>;
}) {
  const week = parseWeek((await params).week);
  if (!week) notFound();
  const { db, member, plan, cycle: active } = await pageContext();
  const cycle = parseCycle((await searchParams).cycle, active);
  const ticks = await listTicks(db, member.householdId, Number(week), cycle);
  const aisles = basketByAisle(plan, week, cycle);
  const gaps = shortfalls(plan, week, cycle);
  const total = aisles.reduce((n, a) => n + a.rows.length, 0);
  const done = aisles.reduce((n, a) => n + a.rows.filter(r => ticks.has(r.food)).length, 0);

  return (
    <>
      <WeekHead plan={plan} week={week} />
      <WeekTabs week={week} current="Basket" />
      <CyclePills base={`/week/${week}/basket`} cycle={cycle} />
      <p className="notes">{plan.scaffold.freezer_bank.cycle_1.description}</p>
      {gaps.short.length > 0 && (
        <p className="callout warn">
          A swap this week means nothing buys: {gaps.short.map(s => `${Math.round(s.eats - s.buys)}g ${s.food.replace(/_/g, ' ')}`).join(', ')}.
          Add it to the order separately, or swap the night that needs it.
        </p>
      )}
      <div className="row" style={{ justifyContent: 'space-between', marginBottom: '.8rem' }}>
        <span className="muted small">{done} of {total} ticked - shared between both phones</span>
        {done > 0 && (
          <form action={clearTicksAction}>
            <input type="hidden" name="week" value={week} />
            <input type="hidden" name="cycle" value={cycle} />
            <ConfirmButton className="btn quiet small" message={`Clear every tick for week ${week}, cycle ${cycle}? This clears them on both phones.`}>Clear ticks</ConfirmButton>
          </form>
        )}
      </div>
      {aisles.map(a => (
        <section key={a.aisle} className="aisle">
          <h3>{a.label}</h3>
          <ul>
            {a.rows.map(r => (
              <BasketItem key={r.food} week={week} cycle={cycle} food={r.food} qty={r.qty} label={r.label}
                note={r.note} uses={r.uses} ticked={ticks.has(r.food)} />
            ))}
          </ul>
        </section>
      ))}
    </>
  );
}
