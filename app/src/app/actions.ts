'use server';

// Every write the app makes. Each action checks the sign-in cookie first, then
// checks its inputs against what exists, so a forged POST with a made-up day
// or recipe gets an error and changes nothing.

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { cookies } from 'next/headers';
import { DAYS, type PotPolicy } from '@/lib/plan/swaps';
import type { Settings } from '@/lib/plan/slots';
import type { Day } from '@/lib/plan/types';
import { orBack } from '@/server/action-errors';
import { getFileStore } from '@/server/files';
import { authConfig, makeSessionToken, passphraseMatches, SESSION_COOKIE, SESSION_DAYS } from '@/server/passphrase';
import { Invalid, loadBasePlan, restoreDinner, saveSwap } from '@/server/plan-store';
import { signedInOrThrow } from '@/server/session';
import { SETTINGS_COOKIE, SETTINGS_MAX_AGE, validateSettings } from '@/server/settings';
import { parseWeek } from '@/server/context';

const str = (f: FormData, k: string) => {
  const v = f.get(k);
  return typeof v === 'string' ? v : '';
};

function weekAndDay(f: FormData): { week: string; day: Day } {
  const week = parseWeek(str(f, 'week'));
  const day = str(f, 'day') as Day;
  if (!week || !DAYS.includes(day)) throw new Invalid('Bad week or day');
  return { week, day };
}

// ----------------------------------------------------------------- swaps

export async function swapDinnerAction(f: FormData) {
  await signedInOrThrow();
  const { week, day } = weekAndDay(f);
  const recipeId = str(f, 'recipeId');
  const policy: PotPolicy = str(f, 'potPolicy') === 'shrink' ? 'shrink' : 'bank';
  // If it fails I go back to the same preview, so trying again is one tap.
  // An id that isn't even shaped like one goes back to the list instead.
  const back = /^[a-z0-9_]{1,80}$/.test(recipeId)
    ? `/week/${week}/swap/${day}?to=${recipeId}${policy === 'shrink' ? '&policy=shrink' : ''}`
    : `/week/${week}/swap/${day}`;
  const done = await orBack(back, () => saveSwap(getFileStore(), { week, day, recipeId, potPolicy: policy }));
  revalidatePath('/', 'layout');
  // Picking the night's own rota dinner is a restore, so I land the same way
  // the restore button does, without the "Swapped" note.
  redirect(done === 'restored' ? `/week/${week}#${day}` : `/week/${week}?swapped=${day}#${day}`);
}

export async function restoreDinnerAction(f: FormData) {
  await signedInOrThrow();
  const { week, day } = weekAndDay(f);
  await orBack(`/week/${week}#${day}`, () => restoreDinner(getFileStore(), week, day));
  revalidatePath('/', 'layout');
  redirect(`/week/${week}#${day}`);
}

// -------------------------------------------------------------- settings

// Settings are this phone's own, so saving them is a cookie, not a commit.
export async function saveSettingsAction(f: FormData) {
  await signedInOrThrow();
  const s: Settings = {
    delivery_day: str(f, 'delivery_day'),
    week_start_day: str(f, 'week_start_day'),
    anchor_date: str(f, 'anchor_date'),
    current_cycle: str(f, 'current_cycle'),
  };
  await orBack('/settings', async () => validateSettings(await loadBasePlan(getFileStore()), s));
  (await cookies()).set(SETTINGS_COOKIE, JSON.stringify(s), {
    httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', path: '/', maxAge: SETTINGS_MAX_AGE,
  });
  revalidatePath('/', 'layout');
  redirect('/settings?saved=1');
}

// --------------------------------------------------------------- sign in

export async function signInAction(f: FormData) {
  // Every attempt waits a second, right or wrong, to slow down guessing.
  await new Promise(r => setTimeout(r, 1000));
  const auth = authConfig();
  if (!passphraseMatches(str(f, 'passphrase'), auth.passphrase)) redirect('/sign-in?error=1');
  (await cookies()).set(SESSION_COOKIE, makeSessionToken(auth), {
    httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', path: '/',
    maxAge: SESSION_DAYS * 24 * 60 * 60,
  });
  // Always home, never a page named in the request, so the form can't be
  // used to bounce someone off to another site.
  redirect('/');
}

export async function signOutAction() {
  (await cookies()).delete(SESSION_COOKIE);
  redirect('/sign-in');
}
