import { redirect } from 'next/navigation';
import { DAYS } from '@/lib/plan/swaps';
import type { Day } from '@/lib/plan/types';
import { parseWeek } from '@/server/context';

// The "put it in the rota" form on a recipe page is a plain GET form, so it
// lands here and I send it on to the right swap preview.
export default async function SwapRedirect({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const q = await searchParams;
  const week = parseWeek(q.week ?? '');
  const day = q.day as Day;
  if (!week || !DAYS.includes(day)) redirect('/');
  redirect(`/week/${week}/swap/${day}${q.to ? `?to=${encodeURIComponent(q.to)}` : ''}`);
}
