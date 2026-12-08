import { redirect } from 'next/navigation';
import { DAYS } from '@/lib/plan/swaps';
import type { Day } from '@/lib/plan/types';
import { oneParam, type SearchParams } from '@/lib/search-params';
import { parseWeek } from '@/server/context';

// The "put it in the rota" form on a recipe page is a plain GET form, so it
// lands here and I send it on to the right swap preview.
export default async function SwapRedirect({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const sp = await searchParams;
  const week = parseWeek(oneParam(sp.week) ?? '');
  const day = oneParam(sp.day) as Day;
  const to = oneParam(sp.to);
  if (!week || !DAYS.includes(day)) redirect('/');
  redirect(`/week/${week}/swap/${day}${to ? `?to=${encodeURIComponent(to)}` : ''}`);
}
