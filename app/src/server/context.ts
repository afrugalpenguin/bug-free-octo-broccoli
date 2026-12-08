// What every page needs: the plan with its swaps applied, this phone's
// settings, and where today falls in the rota.

import 'server-only';
import { cookies } from 'next/headers';
import { cache } from 'react';
import { activeCycle, localDate, todaySlot } from '@/lib/plan/slots';
import { WEEKS, type Cycle } from '@/lib/plan/types';
import { getFileStore } from './files';
import { loadPlan } from './plan-store';
import { requireMember } from './session';
import { SETTINGS_COOKIE, settingsFromCookie } from './settings';

export const pageContext = cache(async () => {
  const member = await requireMember();
  const { base, plan, swaps } = await loadPlan(getFileStore());
  const settings = settingsFromCookie(plan, (await cookies()).get(SETTINGS_COOKIE)?.value);
  const today = localDate(new Date());
  return {
    member, base, plan, swaps, settings, today,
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
