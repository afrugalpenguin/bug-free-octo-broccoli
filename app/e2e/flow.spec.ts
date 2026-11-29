import { expect, test } from '@playwright/test';
import { linkSentTo, signIn } from './helpers';

test('a stranger is not let in and gets no email', async ({ page }) => {
  await page.goto('/week/1');
  await expect(page).toHaveURL(/sign-in/);
  await page.getByLabel('Email me a sign-in link').fill('stranger@example.org');
  await page.getByRole('button', { name: 'Send the link' }).click();
  await expect(page.getByText('sign-in link is on its way')).toBeVisible();
  expect(linkSentTo('stranger@example.org')).toBe(false);
});

test('she swaps a pot night, sees the preview, and can put it back', async ({ page }) => {
  await signIn(page, 'her@example.com');
  await page.goto('/week/1');
  const tue = page.locator('li#tue');
  await tue.getByRole('link', { name: 'Swap' }).click();
  await page.getByPlaceholder('Search recipes').fill('goulash');
  await page.getByRole('button', { name: 'Search' }).click();
  await page.getByRole('link', { name: 'Choose' }).first().click();

  await expect(page.getByRole('heading', { name: 'What happens to the batch' })).toBeVisible();
  await expect(page.getByText(/8 freezer \(was 4 tue, 4 wed, 4 freezer\)/)).toBeVisible();
  await page.screenshot({ path: 'e2e/shots/swap-preview.png', fullPage: true });
  await page.getByRole('button', { name: 'Swap it in' }).click();

  await expect(page.getByText('Swapped. The basket')).toBeVisible();
  await expect(tue.getByText('Goulash')).toBeVisible();
  await expect(tue.getByText('Rota default:')).toBeVisible();
  await page.screenshot({ path: 'e2e/shots/week-after-swap.png', fullPage: true });

  await page.goto('/week/1/saturday?cycle=1');
  await expect(page.getByText(/8 portions to a bag for the freezer/)).toBeVisible();

  await page.goto('/week/1');
  await tue.getByRole('button', { name: /Put back/ }).click();
  await expect(tue.getByText('Rota default:')).toHaveCount(0);
});

test('swapping the roast warns about the leftovers that needed it', async ({ page }) => {
  await signIn(page, 'her@example.com');
  await page.goto('/week/1/swap/sun?to=ee_goulash');
  await expect(page.getByText(/relied on/)).toBeVisible();
  await expect(page.getByText(/chicken roast meat/i).first()).toBeVisible();
});

test('basket ticks are shared between the two of us', async ({ browser }) => {
  const her = await browser.newPage();
  await signIn(her, 'her@example.com');
  await her.goto('/week/2/basket?cycle=1');
  const first = her.locator('.basket-item').first();
  const label = (await first.locator('.food').textContent())!.trim();
  await first.getByRole('button', { name: /^Tick / }).click();
  await expect(first).toHaveClass(/done/);
  await her.waitForTimeout(500);
  await her.screenshot({ path: 'e2e/shots/basket.png' });

  const him = await browser.newPage();
  await signIn(him, 'him@example.com');
  await him.goto('/week/2/basket?cycle=1');
  await expect(him.locator('.basket-item.done .food').first()).toHaveText(label);

  him.on('dialog', d => d.accept());
  await him.getByRole('button', { name: 'Clear ticks' }).click();
  await expect(him.locator('.basket-item.done')).toHaveCount(0);
});

test('settings: delivery day is shared, week start is personal', async ({ browser }) => {
  const her = await browser.newPage();
  await signIn(her, 'her@example.com');
  await her.goto('/settings');
  await her.getByLabel('Delivery day', { exact: true }).selectOption('thu');
  await her.getByLabel('Week starts on', { exact: true }).selectOption('mon');
  await her.getByRole('button', { name: 'Save' }).click();
  await expect(her.getByText('Saved.')).toBeVisible();

  const him = await browser.newPage();
  await signIn(him, 'him@example.com');
  await him.goto('/settings');
  await expect(him.getByLabel('Delivery day', { exact: true })).toHaveValue('thu');
  await expect(him.getByLabel('Week starts on', { exact: true })).toHaveValue('sun');

  await her.getByLabel('Delivery day', { exact: true }).selectOption('fri');
  await her.getByRole('button', { name: 'Save' }).click();
  await expect(her.getByText('Saved.')).toBeVisible();
});

test('today, the bank and a recipe page render', async ({ page }) => {
  await signIn(page, 'her@example.com');
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Tonight' })).toBeVisible();
  await page.screenshot({ path: 'e2e/shots/today.png', fullPage: true });
  await page.goto('/bank?q=salmon');
  await expect(page.getByRole('heading', { name: 'The recipe bank' })).toBeVisible();
  await page.screenshot({ path: 'e2e/shots/bank.png', fullPage: true });
  await page.goto('/week/1/saturday');
  await page.screenshot({ path: 'e2e/shots/saturday.png' });
});
