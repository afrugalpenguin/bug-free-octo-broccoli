import Link from 'next/link';
import { RecipeCard } from '@/components/RecipeCard';
import { pageContext } from '@/server/context';
import { bankSlots, recipeCardData } from '@/lib/plan/view';
import { oneParam, type SearchParams } from '@/lib/search-params';

export default async function Bank({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const { plan, base } = await pageContext();
  const q = (oneParam((await searchParams).q) ?? '').trim().toLowerCase();
  const entries = Object.entries(base.recipes)
    .filter(([, r]) => r.category === 'bank')
    .filter(([id, r]) => !q || r.name.toLowerCase().includes(q) || id.includes(q)
      || (r.bucket ?? '').toLowerCase().includes(q)
      || (r.ingredients ?? []).some(i => (i.display ?? i.food).toLowerCase().includes(q)));
  const buckets = [...new Set(entries.map(([, r]) => r.bucket ?? 'Other'))];
  const waiting = entries.filter(([, r]) => r.incomplete).length;

  return (
    <>
      <h1>The recipe bank</h1>
      <p className="lede">Recipes graded and parked. Search by name or by an ingredient, then swap one into any night.</p>
      <form className="row" style={{ marginBottom: '1rem' }}>
        <input className="text" type="search" name="q" defaultValue={q} placeholder="Search, e.g. salmon or orzo" style={{ flex: 1 }} />
        <button className="btn secondary">Search</button>
      </form>
      <p className="row" style={{ marginBottom: '1rem' }}><Link className="btn" href="/recipes/new">Add a recipe</Link></p>
      {waiting > 0 && <p className="callout warn">{waiting} of these still need checking, so they show no macros yet.</p>}
      {buckets.map(b => (
        <section key={b} style={{ marginBottom: '1.2rem' }}>
          <h2>{b}</h2>
          <div className="grid two">
            {entries.filter(([, r]) => (r.bucket ?? 'Other') === b).map(([id]) => {
              const card = recipeCardData(plan, id);
              if (!card) return null;
              const slots = bankSlots(plan, base, id);
              return <RecipeCard key={id} card={card} extra={slots.length ? <p className="notes small">{slots.join(' / ')}</p> : null} />;
            })}
          </div>
        </section>
      ))}
      {entries.length === 0 && <p className="muted">Nothing matches that.</p>}
    </>
  );
}
