import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { E2E_DATA } from '../playwright.config';
import { signIn } from './helpers';

// I look for this test's own swap rather than count them, so another test's
// swaps in the same copy of data/ can't break it, whatever order they run in.
type Swap = { week: string; day: string; recipeId: string };
function swapIn(week: string, day: string): Swap | undefined {
  const { swaps } = JSON.parse(readFileSync(join(E2E_DATA, 'swaps.json'), 'utf8')) as { swaps: Swap[] };
  return swaps.find(s => s.week === week && s.day === day);
}

test('a wrong passphrase is not let in', async ({ page }) => {
  await page.goto('/week/1');
  await expect(page).toHaveURL(/sign-in/);
  await signIn(page, 'wrong horse battery staple');
  await expect(page.getByText("That's not it")).toBeVisible();
  await page.goto('/week/1');
  await expect(page).toHaveURL(/sign-in/);
});

test('she swaps a pot night, sees the preview, and can put it back', async ({ page }) => {
  await signIn(page);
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
  expect(swapIn('1', 'tue')?.recipeId).toBe('ee_goulash');
  await expect(tue.getByText('Goulash')).toBeVisible();
  await expect(tue.getByText('Rota default:')).toBeVisible();
  await page.screenshot({ path: 'e2e/shots/week-after-swap.png', fullPage: true });

  await page.goto('/week/1/saturday?cycle=1');
  await expect(page.getByText(/8 portions to a bag for the freezer/)).toBeVisible();

  await page.goto('/week/1');
  await tue.getByRole('button', { name: /Put back/ }).click();
  await expect(tue.getByText('Rota default:')).toHaveCount(0);
  expect(swapIn('1', 'tue')).toBeUndefined();
});

test('swapping the roast warns about the leftovers that needed it', async ({ page }) => {
  await signIn(page);
  await page.goto('/week/1/swap/sun?to=ee_goulash');
  await expect(page.getByText(/relied on/)).toBeVisible();
  await expect(page.getByText(/chicken roast meat/i).first()).toBeVisible();
});

test('basket ticks stay on the phone that ticked them', async ({ browser }) => {
  const her = await browser.newPage();
  await signIn(her);
  await her.goto('/week/2/basket?cycle=1');
  const first = her.locator('.basket-item').first();
  await first.getByRole('button', { name: /^Tick / }).click();
  await expect(first).toHaveClass(/done/);
  await her.reload();
  await expect(her.locator('.basket-item').first()).toHaveClass(/done/);
  await her.screenshot({ path: 'e2e/shots/basket.png' });

  const him = await browser.newPage();
  await signIn(him);
  await him.goto('/week/2/basket?cycle=1');
  await expect(him.locator('.basket-item.done')).toHaveCount(0);

  her.on('dialog', d => d.accept());
  await her.getByRole('button', { name: 'Clear ticks' }).click();
  await expect(her.locator('.basket-item.done')).toHaveCount(0);
});

test('settings are kept on each phone', async ({ browser }) => {
  const her = await browser.newPage();
  await signIn(her);
  await her.goto('/settings');
  await her.getByLabel('Delivery day', { exact: true }).selectOption('thu');
  await her.getByRole('button', { name: 'Save' }).click();
  await expect(her.getByText('Saved on this phone.')).toBeVisible();
  await her.reload();
  await expect(her.getByLabel('Delivery day', { exact: true })).toHaveValue('thu');

  const him = await browser.newPage();
  await signIn(him);
  await him.goto('/settings');
  await expect(him.getByLabel('Delivery day', { exact: true })).toHaveValue('fri');
});

test('today, the bank and a recipe page render', async ({ page }) => {
  await signIn(page);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Tonight' })).toBeVisible();
  await page.screenshot({ path: 'e2e/shots/today.png', fullPage: true });
  await page.goto('/bank?q=salmon');
  await expect(page.getByRole('heading', { name: 'The recipe bank' })).toBeVisible();
  await page.screenshot({ path: 'e2e/shots/bank.png', fullPage: true });
  await page.goto('/week/1/saturday');
  await page.screenshot({ path: 'e2e/shots/saturday.png' });
});
