// Who is asking, and which household they belong to. Every page and every
// server action starts here. The household id comes from the membership row
// for the signed-in login - nothing the browser sends can change it.

import 'server-only';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { cache } from 'react';
import { dbReady, getDb } from '@/db';
import { getAuth, isAllowed } from './auth';
import { joinTheHousehold, membershipFor } from './store';

export interface Member {
  userId: string;
  name: string;
  email: string;
  householdId: string;
  role: string;
}

async function lookup(): Promise<Member | null> {
  // Headers first: it marks the page as per-request before anything touches
  // the database, so a build never tries to prerender a signed-in page.
  const h = await headers();
  await dbReady();
  const s = await getAuth().api.getSession({ headers: h });
  if (!s) return null;
  // Checked on every request, so taking an email off the list locks it out
  // straight away rather than when its session expires.
  if (!isAllowed(s.user.email)) return null;
  const db = getDb();
  const m = (await membershipFor(db, s.user.id)) ?? (await joinTheHousehold(db, s.user.id));
  return { userId: s.user.id, name: s.user.name, email: s.user.email, householdId: m.householdId, role: m.role };
}

export const currentMember = cache(lookup);

// For pages: send anyone not signed in to the sign-in page.
export async function requireMember(): Promise<Member> {
  const m = await currentMember();
  if (!m) redirect('/sign-in');
  return m;
}

// For server actions: throw rather than redirect, so a forged POST gets
// nothing back.
export async function memberOrThrow(): Promise<Member> {
  const m = await currentMember();
  if (!m) throw new Error('Not signed in');
  return m;
}
