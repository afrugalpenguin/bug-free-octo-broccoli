import { RecipeBody } from './RecipeCard';
import { recipeCardData } from '@/lib/plan/view';
import type { Plan } from '@/lib/plan/types';

// A recipe laid out flat inside a cook-through step: everything showing, no
// folding, because nobody should have to tap with flour on their hands.
export function InlineRecipe({ plan, id, heading, callout }: { plan: Plan; id: string; heading: string; callout: string | null }) {
  const card = recipeCardData(plan, id);
  if (!card) return null;
  const serves = plan.recipes[card.targetId].serves;
  return (
    <div className="inline-recipe">
      <h3>{heading}{serves ? <span>Serves {serves}</span> : null}</h3>
      {callout && <p className="callout">{callout}</p>}
      {card.notes && <p className="notes">{card.notes}</p>}
      <RecipeBody card={card} />
      {card.macro && <div className="macro">{card.macro} <em>per portion</em></div>}
    </div>
  );
}
