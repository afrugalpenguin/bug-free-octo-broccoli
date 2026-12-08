import Link from 'next/link';
import { notFound } from 'next/navigation';
import { swapDinnerAction } from '@/app/actions';
import { errorText } from '@/server/action-errors';
import { pageContext, parseWeek } from '@/server/context';
import { DAYS, previewSwap, type PotPolicy } from '@/lib/plan/swaps';
import { slotName } from '@/lib/plan/slots';
import { swapCandidates } from '@/lib/plan/view';
import type { Day } from '@/lib/plan/types';
import { oneParam, type SearchParams } from '@/lib/search-params';

// Two steps on one page. Without ?to= it is a search of everything she can
// swap in. With ?to= it is the preview: what the basket, the pots and the
// macros do if she goes ahead, and a button to confirm.
export default async function SwapDinner({ params, searchParams }: {
  params: Promise<{ week: string; day: string }>;
  searchParams: Promise<SearchParams>;
}) {
  const p = await params;
  const week = parseWeek(p.week);
  const day = p.day as Day;
  if (!week || !DAYS.includes(day)) notFound();
  const { plan, base, swaps, settings, cycle } = await pageContext();
  const sp = await searchParams;
  const q = { q: oneParam(sp.q), to: oneParam(sp.to), policy: oneParam(sp.policy), error: sp.error };
  const dayLabel = slotName(plan, day, settings.delivery_day);
  const current = plan.rotation.weeks[week].dinners[day];
  const currentName = current === 'scaffold:pizza' ? 'Pizza night' : plan.recipes[current]?.name ?? current;
  const back = `/week/${week}/swap/${day}`;
  // A swap that failed comes back here with a code, never with text.
  const error = errorText(q.error);

  if (!q.to || !Object.hasOwn(base.recipes, q.to)) {
    const results = swapCandidates(base, q.q ?? '');
    return (
      <>
        <p className="small"><Link href={`/week/${week}#${day}`}>Back to week {week}</Link></p>
        <h1>Swap {dayLabel}, week {week}</h1>
        <p className="lede">Now: <strong>{currentName}</strong>. Pick what you would rather have.</p>
        {error && <p className="callout warn">{error}</p>}
        <form className="row" style={{ marginBottom: '1rem' }}>
          <input className="text" type="search" name="q" defaultValue={q.q ?? ''} placeholder="Search recipes" style={{ flex: 1 }} />
          <button className="btn secondary">Search</button>
        </form>
        <ul className="stack" style={{ listStyle: 'none' }}>
          {results.map(r => (
            <li key={r.id} className="result">
              <Link href={`${back}?to=${r.id}`}>
                {r.name}
                <small>
                  {r.bucket ?? r.category}{r.serves < 4 ? ` · serves ${r.serves}, made x${Math.ceil(4 / r.serves)}` : ''}
                  {r.needsChecking ? ' · needs checking' : ''}
                </small>
                <small>{r.macro ?? 'No macros yet'}</small>
              </Link>
              <Link className="btn small secondary" href={`${back}?to=${r.id}`}>Choose</Link>
            </li>
          ))}
          {results.length === 0 && <li className="muted">Nothing matches. <Link href="/recipes/new">Add a recipe</Link>?</li>}
        </ul>
      </>
    );
  }

  const policy: PotPolicy = q.policy === 'shrink' ? 'shrink' : 'bank';
  const others = swaps.map(({ week: w, day: d, recipeId, potPolicy }) => ({ week: w, day: d, recipeId, potPolicy }));
  const pv = previewSwap(base, others, { week, day, recipeId: q.to, potPolicy: policy }, cycle);
  const incoming = base.recipes[q.to];
  const potAffected = pv.potChanges.length > 0;
  const nothing = !pv.basket.added.length && !pv.basket.removed.length && !pv.basket.changed.length;

  return (
    <>
      <p className="small"><Link href={back}>Back to the list</Link></p>
      <h1>{dayLabel}, week {week}</h1>
      <p className="lede"><s>{currentName}</s> to <strong>{incoming.name}</strong></p>
      {error && <p className="callout warn">{error}</p>}

      {pv.batches > 1 && <p className="callout">{incoming.name} serves {incoming.serves}, so it gets made x{pv.batches} to feed four.</p>}
      {pv.bankedPortions > 0 && <p className="callout good">That makes {pv.bankedPortions} more than tonight needs. They go in the freezer.</p>}
      {incoming.incomplete && <p className="callout warn">This recipe still needs checking, so its macros and shopping are incomplete.</p>}

      {potAffected && (
        <section className="block">
          <h2>What happens to the batch</h2>
          <ul className="diff">{pv.potChanges.map(c => <li key={c} className="chg">{c}</li>)}</ul>
          <div className="pills" style={{ marginTop: '.6rem' }}>
            <Link className="pill" href={`${back}?to=${q.to}`} aria-current={policy === 'bank' ? 'page' : undefined}>Bank the spare portions</Link>
            <Link className="pill" href={`${back}?to=${q.to}&policy=shrink`} aria-current={policy === 'shrink' ? 'page' : undefined}>Make less instead</Link>
          </div>
        </section>
      )}

      {(pv.shortfalls.length > 0 || pv.missingSources.length > 0) && (
        <section className="callout warn">
          <strong>Something else in the week relied on {currentName}.</strong>
          <ul className="diff" style={{ marginTop: '.4rem' }}>
            {pv.shortfalls.map(s => (
              <li key={s.food} className="del">
                {s.food.replace(/_/g, ' ')}: {s.eatenBy.length ? `${s.eatenBy.join(', ')} still need it` : 'still needed'} and nothing buys it
                {s.buys > 0 ? ` (buys ${Math.round(s.buys)}g, eats ${Math.round(s.eats)}g)` : ''}
              </li>
            ))}
            {pv.missingSources.map(m => <li key={m.recipe + m.source} className="del">{m.recipe} takes portions of {m.source}, which is not being made</li>)}
          </ul>
          <p className="small" style={{ marginTop: '.4rem' }}>You can swap those nights too, or go ahead and buy it separately.</p>
        </section>
      )}

      <section className="block">
        <h2>Basket for week {week}, cycle {cycle}</h2>
        {nothing ? <p className="muted">No change to the shopping.</p> : (
          <ul className="diff">
            {pv.basket.added.map(x => <li key={`a${x}`} className="add">{x}</li>)}
            {pv.basket.removed.map(x => <li key={`r${x}`} className="del">{x}</li>)}
            {pv.basket.changed.map(x => <li key={`c${x}`} className="chg">{x}</li>)}
          </ul>
        )}
        <p className="notes small">Average weekday per adult: {pv.weekdayAverage.before} <br />becomes {pv.weekdayAverage.after}</p>
      </section>

      <form action={swapDinnerAction} className="row">
        <input type="hidden" name="week" value={week} />
        <input type="hidden" name="day" value={day} />
        <input type="hidden" name="recipeId" value={q.to} />
        <input type="hidden" name="potPolicy" value={policy} />
        <button className="btn">Swap it in</button>
        <Link className="btn secondary" href={`/week/${week}#${day}`}>Cancel</Link>
      </form>
    </>
  );
}
