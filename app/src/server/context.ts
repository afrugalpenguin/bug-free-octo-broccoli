// What every page needs: who is asking, their household's plan with its swaps
// applied, their settings, and where today falls in the rota.

import 'server-only';
import { cache } from 'react';
import { getDb } from '@/db';
import { activeCycle, localDate, todaySlot } from '@/lib/plan/slots';
import { WEEKS, type Cycle } from '@/lib/plan/types';
import { requireMember } from './session';
import { getSettings, loadPlan } from './store';

export const pageContext = cache(async () => {
  const member = await requireMember();
  const db = getDb();
  const { base, plan, swaps } = await loadPlan(db, member.householdId);
  const settings = await getSettings(db, member.householdId, member.userId, plan);
  const today = localDate(new Date());
  return {
    db, member, base, plan, swaps, settings, today,
    todaySlot: todaySlot(plan, settings, today),
    cycle: activeCycle(plan, settings, today),
  };
});

export type PageContext = Awaited<ReturnType<typeof pageContext>>;

// Route params arrive as strings from the URL, so I check them against what
// exists before using them anywhere.
export function parseWeek(w: string): string | null {
  return (WEEKS as readonly string[]).includes(w) ? w : null;
}

export function parseCycle(c: string | string[] | undefined, fallback: Cycle): Cycle {
  return c === '1' ? 1 : c === '2' ? 2 : fallback;
}
