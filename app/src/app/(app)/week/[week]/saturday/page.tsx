import { notFound } from 'next/navigation';
import { InlineRecipe } from '@/components/InlineRecipe';
import { WeekHead } from '@/components/WeekHead';
import { CyclePills, WeekTabs } from '@/components/WeekTabs';
import { cookThrough } from '@/lib/plan/cook';
import { pageContext, parseCycle, parseWeek } from '@/server/context';

export default async function Saturday({ params, searchParams }: {
  params: Promise<{ week: string }>; searchParams: Promise<{ cycle?: string }>;
}) {
  const week = parseWeek((await params).week);
  if (!week) notFound();
  const { plan, settings, cycle: active } = await pageContext();
  const cycle = parseCycle((await searchParams).cycle, active);
  const { steps, notMade } = cookThrough(plan, week, cycle, settings.delivery_day);

  return (
    <>
      <WeekHead plan={plan} week={week} />
      <WeekTabs week={week} current="Saturday" />
      <CyclePills base={`/week/${week}/saturday`} cycle={cycle} />
      <p className="lede">Top to bottom, in order. Everything you need is on this page, so you should never have to leave it.</p>
      {steps.map(s => (
        <section key={s.n} className="step">
          <h2><span className="step-n">{s.n}</span>{s.title}</h2>
          {s.detail && <p className="step-detail">{s.detail}</p>}
          {s.recipes.map(r => <InlineRecipe key={r.id + r.heading} plan={plan} id={r.id} heading={r.heading} callout={r.callout} />)}
          {s.finishers && (
            <div className="inline-recipe">
              <h3>Finishers, added on the day</h3>
              <ul className="ingredients">{s.finishers.map(f => <li key={f.day}><strong>{f.name}</strong> {f.text}</li>)}</ul>
            </div>
          )}
          {s.splits && (s.splits.length ? s.splits.map(sp => (
            <div key={sp.recipe} className="inline-recipe">
              <h3>{sp.recipe}</h3>
              <ul className="ingredients">{sp.lines.map(l => <li key={l}>{l}</li>)}</ul>
            </div>
          )) : <p className="notes">Nothing to divide this week.</p>)}
          {s.nightBefore && (
            <div className="inline-recipe"><h3>{s.nightBefore.recipe}</h3><p className="callout">{s.nightBefore.text}</p></div>
          )}
        </section>
      ))}
      <section className="step">
        <h2>Not made tonight</h2>
        <p className="step-detail">Still to do during the week.</p>
        <ul className="ingredients">{notMade.map(n => <li key={n}>{n}</li>)}</ul>
      </section>
    </>
  );
}
