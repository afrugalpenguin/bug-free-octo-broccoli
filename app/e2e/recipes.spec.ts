import { expect, test } from '@playwright/test';
import { signIn } from './helpers';

const PASTED = `Weeknight Lentil Soup
Serves 4

Ingredients
1 tbsp olive oil
1 onion, finely chopped
2 garlic cloves, crushed
200g red lentils
1 x 400g tin chopped tomatoes
1 litre vegetable stock
2 tbsp Grandma's secret spice paste

Method
1. Soften the onion in the oil for 5 minutes.
2. Add the garlic, lentils, tomatoes and stock and simmer for 25 minutes.
3. Stir in the paste and blend half of it.`;

test('she pastes a recipe, adds a missing food, saves it and swaps it in', async ({ page }) => {
  await signIn(page, 'her@example.com');
  await page.goto('/recipes/new');
  await page.getByLabel('Or paste the recipe text').fill(PASTED);
  await page.getByRole('button', { name: 'Read it' }).nth(1).click();

  await expect(page.getByLabel('Name', { exact: true })).toHaveValue('Weeknight Lentil Soup');
  await expect(page.getByText(/Read 7 ingredients and 3 steps/)).toBeVisible();
  await expect(page.getByLabel('Line 4', { exact: true })).toHaveValue('200g red lentils');
  await expect(page.locator('.ing-row').nth(3).locator('input[list=food-keys]')).toHaveValue('red_lentils_dry');
  await page.screenshot({ path: 'e2e/shots/add-recipe.png', fullPage: true });

  // The paste has no match in our food table, so it gets added off the label.
  const paste = page.locator('.ing-row').nth(6);
  await paste.getByRole('button', { name: 'New food' }).click();
  await paste.getByLabel('Name', { exact: true }).fill('Secret spice paste');
  await paste.getByLabel('kcal').fill('250');
  await paste.getByLabel('Protein g').fill('5');
  await paste.getByLabel('Carbs g').fill('20');
  await paste.getByLabel('Fat g').fill('15');
  await paste.getByLabel('Fibre g').fill('4');
  await paste.getByRole('button', { name: 'Add food' }).click();
  await expect(paste.locator('input[list=food-keys]')).toHaveValue('secret_spice_paste');
  const grams = paste.getByLabel('Grams');
  if (!(await grams.inputValue())) await grams.fill('30');

  // Anything still unmatched is fine; it would just save as needing checking.
  await page.getByRole('button', { name: 'Save recipe' }).click();
  await expect(page).toHaveURL(/\/recipes\/weeknight_lentil_soup\?saved=1/);
  await expect(page.getByText('Saved.')).toBeVisible();
  await expect(page.locator('.macro').first()).toContainText('kcal');
  await page.screenshot({ path: 'e2e/shots/saved-recipe.png', fullPage: true });

  await page.getByLabel('Week', { exact: true }).selectOption('3');
  await page.getByLabel('Night', { exact: true }).selectOption('mon');
  await page.getByRole('button', { name: 'See what changes' }).click();
  await expect(page).toHaveURL(/\/week\/3\/swap\/mon\?to=weeknight_lentil_soup/);
  await page.getByRole('button', { name: 'Swap it in' }).click();
  await expect(page.locator('li#mon')).toContainText('Weeknight Lentil Soup');

  await page.goto('/bank?q=lentil');
  await expect(page.getByRole('heading', { name: 'Added by us' })).toBeVisible();
  await expect(page.getByText('Week 3 Monday, swapped in')).toBeVisible();
});

test('a half-finished recipe saves as needing checking', async ({ page }) => {
  await signIn(page, 'her@example.com');
  await page.goto('/recipes/new');
  await page.getByLabel('Name', { exact: true }).fill('Mystery Stew');
  await page.getByRole('button', { name: 'Add a line' }).click();
  await page.getByLabel('Line 1', { exact: true }).fill('a splash of something from the back of the cupboard');
  await page.getByLabel('Line 1', { exact: true }).blur();
  await expect(page.getByText(/still needs? a food or a weight/)).toBeVisible();
  await page.getByRole('button', { name: 'Save recipe' }).click();
  await expect(page).toHaveURL(/\/recipes\/mystery_stew/);
  await expect(page.getByText('Still to match:')).toBeVisible();
  await expect(page.getByText('Needs checking').first()).toBeVisible();
});
