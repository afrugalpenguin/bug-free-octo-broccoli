import { RecipeEditor } from '@/components/RecipeEditor';
import { pageContext } from '@/server/context';
import { editorData } from '@/server/editor-data';

export default async function NewRecipe() {
  const { base } = await pageContext();
  const { foods, recipes, buckets } = editorData(base);
  return (
    <>
      <h1>Add a recipe</h1>
      <p className="lede">From a link, from something pasted, or typed in. It goes in the recipe bank, ready to swap into any night.</p>
      <RecipeEditor foods={foods} recipes={recipes} buckets={buckets}
        init={{ id: null, name: '', serves: 4, source: '', bucket: '', notes: '', method: [], rows: [] }} />
    </>
  );
}
