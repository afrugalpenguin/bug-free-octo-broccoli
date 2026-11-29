'use server';

// Every write the app makes. Each action works out the household from the
// session first, then checks its inputs against what exists, so a forged POST
// with someone else's ids or a made-up day gets an error and changes nothing.

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { headers } from 'next/headers';
import { getDb } from '@/db';
import { DAYS, type PotPolicy } from '@/lib/plan/swaps';
import type { Day } from '@/lib/plan/types';
import { getAuth, googleEnabled } from '@/server/auth';
import { memberOrThrow } from '@/server/session';
import { clearTicks, Invalid, loadBasePlan, restoreDinner, saveSettings, saveSwap, setTick } from '@/server/store';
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
  const m = await memberOrThrow();
  const { week, day } = weekAndDay(f);
  const policy = str(f, 'potPolicy') === 'shrink' ? 'shrink' : 'bank';
  await saveSwap(getDb(), m.householdId, m.userId, { week, day, recipeId: str(f, 'recipeId'), potPolicy: policy as PotPolicy });
  revalidatePath('/', 'layout');
  redirect(`/week/${week}?swapped=${day}#${day}`);
}

export async function restoreDinnerAction(f: FormData) {
  const m = await memberOrThrow();
  const { week, day } = weekAndDay(f);
  await restoreDinner(getDb(), m.householdId, week, day);
  revalidatePath('/', 'layout');
  redirect(`/week/${week}#${day}`);
}

// ---------------------------------------------------------------- basket

function weekCycle(f: FormData) {
  const week = Number(str(f, 'week')), cycle = Number(str(f, 'cycle'));
  if (![1, 2, 3, 4].includes(week) || ![1, 2].includes(cycle)) throw new Invalid('Bad week or cycle');
  return { week, cycle };
}

export async function tickAction(f: FormData) {
  const m = await memberOrThrow();
  const { week, cycle } = weekCycle(f);
  await setTick(getDb(), m.householdId, m.userId, week, cycle, str(f, 'food'), str(f, 'on') === '1');
  revalidatePath(`/week/${week}/basket`);
}

export async function clearTicksAction(f: FormData) {
  const m = await memberOrThrow();
  const { week, cycle } = weekCycle(f);
  await clearTicks(getDb(), m.householdId, week, cycle);
  revalidatePath(`/week/${week}/basket`);
}

// -------------------------------------------------------------- settings

export async function saveSettingsAction(f: FormData) {
  const m = await memberOrThrow();
  const db = getDb();
  const plan = await loadBasePlan(db, m.householdId);
  await saveSettings(db, m.householdId, m.userId, plan, {
    delivery_day: str(f, 'delivery_day'),
    week_start_day: str(f, 'week_start_day'),
    anchor_date: str(f, 'anchor_date'),
    current_cycle: str(f, 'current_cycle'),
  });
  revalidatePath('/', 'layout');
  redirect('/settings?saved=1');
}

// --------------------------------------------------------------- sign in

export async function signInWithEmailAction(f: FormData) {
  const email = str(f, 'email').trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) redirect('/sign-in?error=email');
  await getAuth().api.signInMagicLink({ body: { email, callbackURL: '/' }, headers: await headers() });
  redirect('/sign-in?sent=1');
}

export async function signInWithGoogleAction() {
  if (!googleEnabled) redirect('/sign-in');
  const res = await getAuth().api.signInSocial({ body: { provider: 'google', callbackURL: '/' }, headers: await headers() });
  if (!res.url) redirect('/sign-in?error=google');
  redirect(res.url);
}

export async function signOutAction() {
  await getAuth().api.signOut({ headers: await headers() });
  redirect('/sign-in');
}
