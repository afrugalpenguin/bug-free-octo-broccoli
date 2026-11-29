import Link from 'next/link';
import { notFound } from 'next/navigation';
import { RecipeCard } from '@/components/RecipeCard';
import { pageContext } from '@/server/context';
import { orderedSlots, slotName } from '@/lib/plan/slots';
import { bankSlots, recipeCardData } from '@/lib/plan/view';
import { WEEKS } from '@/lib/plan/types';

export default async function RecipePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { plan, base, settings, todaySlot } = await pageContext();
  if (!base.recipes[id]) notFound();
  const card = recipeCardData(plan, id);
  if (!card) notFound();
  const slots = bankSlots(plan, base, id);
  const alias = base.recipes[id].alias;

  return (
    <>
      <p className="small"><Link href="/bank">Recipe bank</Link></p>
      <RecipeCard card={card} open link={false} heading="h2"
        extra={slots.length ? <p className="notes small">{slots.join(' / ')}</p> : null} />
      <div className="row" style={{ marginBottom: '1rem' }}>
        <Link className="btn secondary small" href={`/recipes/${id}/edit`}>Edit</Link>
        {alias && <Link className="btn secondary small" href={`/recipes/${alias}`}>Go to the recipe it points at</Link>}
      </div>
      {!alias && (
        <form action="/swap" className="block stack">
          <h2>Put it in the rota</h2>
          <input type="hidden" name="to" value={id} />
          <div className="row">
            <label className="field" style={{ flex: 1 }}>Week
              <select name="week" defaultValue={todaySlot.week}>
                {WEEKS.map(w => <option key={w} value={w}>Week {w} - {plan.rotation.weeks[w].theme}</option>)}
              </select>
            </label>
            <label className="field" style={{ flex: 1 }}>Night
              <select name="day" defaultValue="mon">
                {orderedSlots(plan, settings).map(d => <option key={d} value={d}>{slotName(plan, d, settings.delivery_day)}</option>)}
              </select>
            </label>
          </div>
          <button className="btn">See what changes</button>
        </form>
      )}
    </>
  );
}
