import { notFound } from 'next/navigation';
import { RecipeCard } from '@/components/RecipeCard';
import { WeekHead } from '@/components/WeekHead';
import { WeekTabs } from '@/components/WeekTabs';
import { orderedSlots, slotName } from '@/lib/plan/slots';
import { recipeCardData } from '@/lib/plan/view';
import { pageContext, parseWeek } from '@/server/context';

export default async function WeekRecipes({ params }: { params: Promise<{ week: string }> }) {
  const week = parseWeek((await params).week);
  if (!week) notFound();
  const { plan, settings } = await pageContext();
  const w = plan.rotation.weeks[week];
  const cards = (ids: (string | undefined)[]) =>
    ids.filter((id): id is string => Boolean(id)).map(id => recipeCardData(plan, id)).filter(c => c !== null)
      .map(c => <RecipeCard key={c.id} card={c} />);

  return (
    <>
      <WeekHead plan={plan} week={week} />
      <WeekTabs week={week} current="Recipes" />
      {orderedSlots(plan, settings).map(day => {
        const id = w.dinners[day];
        const ids = id === 'scaffold:pizza' ? [plan.scaffold.friday_pizza.boys.recipe, w.friday_pizza_topping, w.friday_salad] : [id];
        return (
          <section key={day} id={day} style={{ marginBottom: '1.2rem' }}>
            <h2>{slotName(plan, day, settings.delivery_day)}</h2>
            <div className="grid">{cards(ids)}</div>
          </section>
        );
      })}
      <section style={{ marginBottom: '1.2rem' }}>
        <h2>Made on Saturday</h2>
        <div className="grid">{cards([w.batch_pot, w.extra_pot, w.lunchbox_protein, w.lunchbox_veg_tray, w.lunchbox_dressing, w.lunchbox, w.flapjack])}</div>
      </section>
      <section>
        <h2>Into the boxes on the day</h2>
        <div className="grid">{cards(Object.values(plan.scaffold.lunch_boxes.protein_schedule).filter(d => d.recipe !== 'week').map(d => d.recipe))}</div>
      </section>
    </>
  );
}
