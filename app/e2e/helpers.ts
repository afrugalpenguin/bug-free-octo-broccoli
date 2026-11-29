import { existsSync, readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { LINK_FILE } from '../playwright.config';

export async function signIn(page: Page, email: string) {
  await page.goto('/sign-in');
  await page.getByLabel('Email me a sign-in link').fill(email);
  await page.getByRole('button', { name: 'Send the link' }).click();
  await page.getByText('sign-in link is on its way').waitFor();
  const lines = existsSync(LINK_FILE) ? readFileSync(LINK_FILE, 'utf8').trim().split('\n') : [];
  const mine = lines.filter(l => l.startsWith(`${email} `)).pop();
  if (!mine) throw new Error(`no sign-in link was sent to ${email}`);
  await page.goto(mine.split(' ')[1]);
}

export function linkSentTo(email: string) {
  return existsSync(LINK_FILE) && readFileSync(LINK_FILE, 'utf8').includes(`${email} `);
}
