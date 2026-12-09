import type { Page } from '@playwright/test';
import { PASSPHRASE } from '../playwright.config';

export async function signIn(page: Page, passphrase = PASSPHRASE) {
  await page.goto('/sign-in');
  await page.getByLabel('Passphrase').fill(passphrase);
  await page.getByRole('button', { name: 'Sign in' }).click();
  // Every attempt waits a second on the server, so I wait for its redirect
  // (home, or back with an error) before a test moves on. Going somewhere
  // else first would cancel the sign-in before its cookie is set.
  await page.waitForURL(u => u.pathname !== '/sign-in' || u.searchParams.has('error'));
}
