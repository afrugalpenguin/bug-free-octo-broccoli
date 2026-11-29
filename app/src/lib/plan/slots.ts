// Slot and weekday maths. A slot is a fixed number of days after delivery:
// slot 0 is delivery day, so prep is always delivery+1 and the roast
// delivery+2, whatever weekday delivery lands on. Lunch boxes are the
// exception and stay on absolute weekdays.

import type { Day, Plan } from './types';

export const WEEKDAY_IDS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;
export const WEEKDAY_NAME: Record<string, string> = {
  mon: 'Monday', tue: 'Tuesday', wed: 'Wednesday', thu: 'Thursday',
  fri: 'Friday', sat: 'Saturday', sun: 'Sunday',
};

export interface Settings {
  delivery_day: string;
  week_start_day: string;
  anchor_date: string;
  current_cycle: string;
}

export const defaultSettings = (plan: Plan): Settings => ({
  delivery_day: plan.scaffold.defaults.delivery_day,
  week_start_day: plan.scaffold.defaults.week_start_day,
  anchor_date: plan.scaffold.defaults.anchor_date,
  current_cycle: plan.scaffold.defaults.current_cycle,
});

const mod = (n: number, m: number) => ((n % m) + m) % m;

export function weekdayAtOffset(n: number, delivery: string) {
  const base = WEEKDAY_IDS.indexOf(delivery as (typeof WEEKDAY_IDS)[number]);
  return WEEKDAY_IDS[mod((base < 0 ? 4 : base) + n, 7)];
}

export const slotName = (plan: Plan, slot: Day, delivery: string) =>
  WEEKDAY_NAME[weekdayAtOffset(Math.max(0, plan.rotation.day_order.indexOf(slot)), delivery)];

// {{day}} is the element's own slot, {{d+N}} is delivery + N days.
export function fillTpl(plan: Plan, text: string, delivery: string, ownSlot: Day | null = null) {
  return text
    .split('{{day}}').join(ownSlot ? slotName(plan, ownSlot, delivery) : '')
    .replace(/\{\{d\+(-?\d+)\}\}/g, (_, n) => WEEKDAY_NAME[weekdayAtOffset(parseInt(n, 10), delivery)]);
}

export function rhythmWhen(r: { offset: number; to?: number; at?: string }, delivery: string) {
  const name = (n: number) => WEEKDAY_NAME[weekdayAtOffset(n, delivery)];
  let label = r.to != null ? `${name(r.offset).slice(0, 3)}-${name(r.to).slice(0, 3)}` : name(r.offset);
  if (r.at === 'bed') label += ', bed';
  return label;
}

// Dinner slots in reading order, from week_start_day. The slots themselves
// never move.
export function orderedSlots(plan: Plan, s: Settings): Day[] {
  const start = WEEKDAY_IDS.indexOf(s.week_start_day as (typeof WEEKDAY_IDS)[number]);
  const pos = (slot: Day) =>
    mod(WEEKDAY_IDS.indexOf(weekdayAtOffset(plan.rotation.day_order.indexOf(slot), s.delivery_day)) - start, 7);
  return [...plan.rotation.day_order].sort((a, b) => pos(a) - pos(b));
}

export function orderedWeekdays(s: Settings) {
  const start = Math.max(0, WEEKDAY_IDS.indexOf(s.week_start_day as (typeof WEEKDAY_IDS)[number]));
  return [...WEEKDAY_IDS.slice(start), ...WEEKDAY_IDS.slice(0, start)];
}

// Today's date in the household's zone, as YYYY-MM-DD. The server runs in
// UTC, so I cannot trust its local date.
export function localDate(now: Date, timeZone = 'Europe/London') {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

// Whole calendar days between two YYYY-MM-DD dates. I count dates, not
// timestamps, so a clock change can never shift the answer. The planner gets
// this wrong across a clock change; this is the fix (PARITY.md Q1).
export function daysBetween(from: string, to: string) {
  const utc = (d: string) => {
    const [y, m, day] = d.split('-').map(Number);
    return Date.UTC(y, m - 1, day);
  };
  return Math.round((utc(to) - utc(from)) / 86400000);
}

export function todaySlot(plan: Plan, s: Settings, today: string) {
  const len = plan.scaffold.defaults.cycle_length_days;
  const into = mod(daysBetween(s.anchor_date, today), len);
  return { week: String(Math.floor(into / 7) + 1), day: plan.rotation.day_order[into % 7] };
}

export function activeCycle(plan: Plan, s: Settings, today: string): 1 | 2 {
  if (s.current_cycle === '1') return 1;
  if (s.current_cycle === '2') return 2;
  const diff = daysBetween(s.anchor_date, today);
  return diff >= 0 && diff < plan.scaffold.defaults.cycle_length_days ? 1 : 2;
}
