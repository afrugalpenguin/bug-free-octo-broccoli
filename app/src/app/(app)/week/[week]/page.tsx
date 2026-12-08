import Link from 'next/link';
import { notFound } from 'next/navigation';
import { restoreDinnerAction } from '@/app/actions';
import { WeekHead } from '@/components/WeekHead';
import { WeekTabs } from '@/components/WeekTabs';
import { errorText } from '@/server/action-errors';
import { pageContext, parseWeek } from '@/server/context';
import { lunchboxDays, menuRows } from '@/lib/plan/view';

export default async function WeekMenu({ params, searchParams }: {
  params: Promise<{ week: string }>; searchParams: Promise<{ swapped?: string; error?: string }>;
}) {
  const week = parseWeek((await params).week);
  if (!week) notFound();
  const { plan, base, settings, todaySlot, swaps } = await pageContext();
  const w = plan.rotation.weeks[week];
  const rows = menuRows(plan, base, week, settings);
  const { swapped: swappedNow, error: errorCode } = await searchParams;
  // A put-back that failed comes back here with a code, never with text.
  const error = errorText(errorCode);
  const who = (day: string) => swaps.find(s => s.week === week && s.day === day);

  return (
    <>
      <WeekHead plan={plan} week={week} />
      <WeekTabs week={week} current="Menu" />
      {swappedNow && <p className="callout good">Swapped. The basket and the Saturday cook-through have caught up.</p>}
      {error && <p className="callout warn">{error}</p>}

      <ul className="menu-list">
        {rows.map(r => {
          const isToday = todaySlot.week === week && todaySlot.day === r.day;
          const swap = who(r.day);
          return (
            <li key={r.day} id={r.day} className={`menu-row${isToday ? ' today-row' : ''}`}>
              <div className="menu-top">
                <span className="menu-day">{r.label}{isToday ? ' (today)' : ''}</span>
                <span className="menu-name">
                  {r.isPizza ? <Link href={`/week/${week}/recipes#${r.day}`}>{r.name}</Link> : <Link href={`/recipes/${r.id}`}>{r.name}</Link>}
                  {r.swapped && <span className="swapped">Swapped</span>}
                </span>
              </div>
              {r.macro && <div className="menu-sub">{r.macro}</div>}
              {r.swapped && (
                <div className="menu-sub">
                  Rota default: {r.defaultName}{r.batches > 1 ? `. Make it x${r.batches} to feed four.` : ''}
                  {swap?.at ? ` Swapped ${new Date(`${swap.at}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}.` : ''}
                </div>
              )}
              {r.seasonal.map(s => (
                <div key={s.season} className="menu-sub"><em>{s.season}: <Link href={`/week/${week}/swap/${r.day}?to=${s.id}`}>{s.name}</Link></em></div>
              ))}
              <div className="menu-actions">
                <Link className="btn quiet small" href={`/week/${week}/swap/${r.day}`}>Swap</Link>
                {r.swapped && (
                  <form action={restoreDinnerAction}>
                    <input type="hidden" name="week" value={week} />
                    <input type="hidden" name="day" value={r.day} />
                    <button className="btn quiet small">Put back {r.defaultName}</button>
                  </form>
                )}
              </div>
            </li>
          );
        })}
      </ul>

      <section className="block">
        <h2>Lunches</h2>
        <p className="notes">
          {plan.scaffold.lunch_boxes.total} boxes, {plan.scaffold.lunch_boxes.count_per_adult} each. Same base every day -
          {' '}{plan.recipes[w.lunchbox_dressing].name.toLowerCase()}, rice, beans and roast veg. The protein changes.
        </p>
        <ul className="boxdays">
          {lunchboxDays(plan, week, settings).map(d => (
            <li key={d.day} className="boxday">
              <strong>{d.name}</strong>
              <span>{d.protein} <em className="muted">{d.when}</em>{d.omega && <span className="tag freezer" style={{ marginLeft: '.4rem' }}>omega-3 day</span>}</span>
              <span className="muted small">{d.macro}</span>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
