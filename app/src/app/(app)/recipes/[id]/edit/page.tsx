import Link from 'next/link';
import { notFound } from 'next/navigation';
import { RecipeEditor } from '@/components/RecipeEditor';
import { pageContext } from '@/server/context';
import { editorData, initFromRecipe } from '@/server/editor-data';

export default async function EditRecipe({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { base } = await pageContext();
  const r = base.recipes[id];
  if (!r) notFound();
  if (r.alias) notFound();
  const { foods, recipes, buckets } = editorData(base);
  return (
    <>
      <p className="small"><Link href={`/recipes/${id}`}>Back to the recipe</Link></p>
      <h1>Edit {r.name}</h1>
      {r.category !== 'bank' && <p className="callout warn">This one is part of the rota. Changes show up in the basket and the Saturday cook-through straight away.</p>}
      <RecipeEditor foods={foods} recipes={recipes} buckets={buckets} init={initFromRecipe(id, r)} />
    </>
  );
}
