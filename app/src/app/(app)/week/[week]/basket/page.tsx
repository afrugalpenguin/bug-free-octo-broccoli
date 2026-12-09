import { notFound } from 'next/navigation';
import { BasketItem } from '@/components/BasketItem';
import { BasketProgress } from '@/components/BasketProgress';
import { WeekHead } from '@/components/WeekHead';
import { CyclePills, WeekTabs } from '@/components/WeekTabs';
import { basketByAisle } from '@/lib/plan/basket';
import { pageContext, parseCycle, parseWeek } from '@/server/context';
import { shortfalls } from '@/lib/plan/shortfall';

export default async function Basket({ params, searchParams }: {
  params: Promise<{ week: string }>; searchParams: Promise<{ cycle?: string }>;
}) {
  const week = parseWeek((await params).week);
  if (!week) notFound();
  const { plan, cycle: active } = await pageContext();
  const cycle = parseCycle((await searchParams).cycle, active);
  const aisles = basketByAisle(plan, week, cycle);
  const gaps = shortfalls(plan, week, cycle);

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
      <BasketProgress week={week} cycle={cycle} foods={aisles.flatMap(a => a.rows.map(r => r.food))} />
      {aisles.map(a => (
        <section key={a.aisle} className="aisle">
          <h3>{a.label}</h3>
          <ul>
            {a.rows.map(r => (
              <BasketItem key={r.food} week={week} cycle={cycle} food={r.food} qty={r.qty} label={r.label}
                note={r.note} uses={r.uses} />
            ))}
          </ul>
        </section>
      ))}
    </>
  );
}
