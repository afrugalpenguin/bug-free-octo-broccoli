// Settings live in a cookie on each phone, the way the Pages planner keeps
// them in localStorage. With one shared passphrase the app can't tell us
// apart, so there is nothing to hang shared settings on, and nothing here is
// worth a commit.

import { defaultSettings, WEEKDAY_IDS, type Settings } from '@/lib/plan/slots';
import type { Plan } from '@/lib/plan/types';
import { Invalid } from './plan-store';

export const SETTINGS_COOKIE = 'fd-settings';
export const SETTINGS_MAX_AGE = 60 * 60 * 24 * 400;

// Four short fields fit in well under this. Anything bigger has been tampered
// with, so I don't even parse it.
const MAX_COOKIE = 512;

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

// Date.parse happily takes 2026-02-31 and rolls it into March, so I build the
// date and check it comes back as the same year, month and day.
function isRealDate(v: string) {
  const m = DATE.exec(v);
  if (!m) return false;
  const [y, mo, day] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const t = new Date(Date.UTC(y, mo - 1, day));
  return t.getUTCFullYear() === y && t.getUTCMonth() === mo - 1 && t.getUTCDate() === day;
}

// One check per field, so a bad field in the cookie only costs that field.
const checks = (plan: Plan): Record<keyof Settings, [(v: string) => boolean, string]> => ({
  delivery_day: [v => plan.scaffold.defaults.delivery_days_allowed.includes(v), 'Delivery day must be Thursday, Friday or Saturday'],
  current_cycle: [v => ['auto', '1', '2'].includes(v), 'Cycle must be auto, 1 or 2'],
  week_start_day: [v => (WEEKDAY_IDS as readonly string[]).includes(v), 'Not a weekday'],
  anchor_date: [isRealDate, 'Not a date'],
});

export function validateSettings(plan: Plan, s: Settings) {
  for (const [k, [ok, msg]] of Object.entries(checks(plan))) {
    const v: unknown = s[k as keyof Settings];
    if (typeof v !== 'string' || !ok(v)) throw new Invalid(msg);
  }
}

export function settingsFromCookie(plan: Plan, raw: string | undefined): Settings {
  const out = defaultSettings(plan);
  if (!raw || raw.length > MAX_COOKIE) return out;
  let parsed: unknown;
  try { parsed = JSON.parse(raw); } catch { return out; /* a broken cookie means defaults */ }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return out;
  // I only read the four keys I know, and only as the cookie's own
  // properties, so __proto__ or anything inherited never gets a look in.
  for (const [k, [ok]] of Object.entries(checks(plan))) {
    if (!Object.hasOwn(parsed, k)) continue;
    const v: unknown = (parsed as Record<string, unknown>)[k];
    if (typeof v === 'string' && ok(v)) out[k as keyof Settings] = v;
  }
  return out;
}
