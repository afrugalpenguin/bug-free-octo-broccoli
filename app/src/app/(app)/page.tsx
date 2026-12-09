import Link from 'next/link';
import { RecipeCard } from '@/components/RecipeCard';
import { pageContext } from '@/server/context';
import { slotName, WEEKDAY_IDS } from '@/lib/plan/slots';
import { lunchboxDays, overview, recipeCardData } from '@/lib/plan/view';

export default async function Today() {
  const { plan, settings, todaySlot, cycle, today } = await pageContext();
  const { week, day } = todaySlot;
  const w = plan.rotation.weeks[week];
  const id = w.dinners[day];
  const dinnerIds = id === 'scaffold:pizza'
    ? [plan.scaffold.friday_pizza.boys.recipe, w.friday_pizza_topping, w.friday_salad]
    : [id];
  // Lunch boxes run on real weekdays, not slots, so I need today's weekday.
  const weekday = WEEKDAY_IDS[(new Date(`${today}T12:00:00Z`).getUTCDay() + 6) % 7];
  const box = lunchboxDays(plan, week, settings).find(d => d.day === weekday);
  const o = overview(plan, settings);

  return (
    <>
      <h1>{slotName(plan, day, settings.delivery_day)}, week {week}</h1>
      <p className="lede">{w.theme} · cycle {cycle}</p>

      <h2>Tonight</h2>
      <div className="grid" style={{ marginBottom: '1rem' }}>
        {dinnerIds.map(d => recipeCardData(plan, d)).filter(c => c !== null).map(c => <RecipeCard key={c.id} card={c} />)}
      </div>
      <p className="row" style={{ marginBottom: '1.2rem' }}>
        <Link className="btn secondary small" href={`/week/${week}/swap/${day}`}>Swap tonight</Link>
        <Link className="btn secondary small" href={`/week/${week}`}>The whole week</Link>
        <Link className="btn secondary small" href={`/week/${week}/basket?cycle=${cycle}`}>Basket</Link>
      </p>

      {box && (
        <section className="block">
          <h2>Lunch box</h2>
          <p>{box.protein} <span className="muted">{box.when}</span></p>
          {w.lunchbox_finishers[weekday] && <p className="notes">Finisher: {w.lunchbox_finishers[weekday]}</p>}
          <p className="muted small">{box.macro}</p>
        </section>
      )}

      <section className="block">
        <h2>The week</h2>
        <ul className="stack" style={{ listStyle: 'none' }}>
          {o.rhythm.map((r, i) => (
            <li key={i} className="row" style={{ alignItems: 'baseline', flexWrap: 'nowrap' }}>
              <strong style={{ flex: '0 0 6rem' }} className="small">{r.when}</strong>
              <span className="muted small" style={{ flex: 1 }}>{r.what}</span>
            </li>
          ))}
        </ul>
      </section>

      <section className="block">
        <h2>The rotation</h2>
        <ul className="stack" style={{ listStyle: 'none' }}>
          {o.weeks.map(x => (
            <li key={x.week}>
              <Link href={`/week/${x.week}`} className={`week-head week${x.week}`} style={{ display: 'block', textDecoration: 'none', marginBottom: 0 }}>
                <strong>Week {x.week}</strong> · {x.theme}<br /><span className="small">{x.line}</span>
              </Link>
            </li>
          ))}
        </ul>
        <p className="notes">{o.freezer.freezer_week}</p>
      </section>
    </>
  );
}
