// How a failed save gets back to the page. A form action can only answer
// with a redirect, so the error rides in the query string, and anyone can
// craft a link with any query string. So the link only ever carries a short
// code, and the page shows my text for that code. Text from the link itself
// is never shown, so nobody can send us a link that puts their words on our
// page.

import { redirect } from 'next/navigation';
import { SaveConflict, StorageUnavailable } from './files/types';
import { Invalid, NotFound } from './plan-store';

const GENERIC = 'Something went wrong. Try again.';

const TEXT: Record<string, string> = {
  conflict: new SaveConflict().message,
  storage: "Couldn't reach the plan on GitHub just now, so nothing was saved. GitHub may be down. Try again in a minute.",
  setup: "The app isn't set up to save yet: GITHUB_TOKEN or GITHUB_REPO is missing on Vercel (see the README). Nothing was saved.",
  token: "GitHub refused the app's token, so nothing was saved. It may have expired (see the README).",
  swaps_file: 'data/swaps.json is not a list of swaps. Fix it by hand before swapping again.',
  bad_day: 'There is no such week or day.',
  no_recipe: "That recipe isn't in the plan any more.",
  alias: 'That recipe points at another one. Swap in that one instead.',
  delivery_day: 'Delivery day must be Thursday, Friday or Saturday.',
  week_start_day: 'The week has to start on a day of the week.',
  anchor_date: 'The anchor date is not a real date.',
  current_cycle: 'Cycle must be auto, 1 or 2.',
  invalid: "That couldn't be saved as it was. Check it and try again.",
};

// The store's own messages that I recognise. Some carry a recipe id from the
// form, so I match them by shape and show my own wording instead. The tests
// throw the real errors at these, so a reworded message gets noticed.
const KNOWN: [string, string | RegExp][] = [
  ['swaps_file', TEXT.swaps_file],
  ['bad_day', 'Bad week or day'],
  ['no_recipe', /^There is no recipe called /],
  ['alias', / points at another recipe - swap in that one instead$/],
  ['delivery_day', 'Delivery day must be Thursday, Friday or Saturday'],
  ['week_start_day', 'Not a weekday'],
  ['anchor_date', 'Not a date'],
  ['current_cycle', 'Cycle must be auto, 1 or 2'],
];

// The code for an error the user should see, or null for one that belongs on
// the error page. A broken swaps.json is a plain Error by design, so I pick
// it out by its message.
export function errorCode(e: unknown): string | null {
  if (e instanceof SaveConflict) return 'conflict';
  if (e instanceof StorageUnavailable) {
    // files/index.ts says "... is not set" when a setting is missing, which
    // no amount of trying again will fix.
    if (/ is not set\b/.test(e.message)) return 'setup';
    return e.message.startsWith('GitHub refused the token') ? 'token' : 'storage';
  }
  if (!(e instanceof Error) || e instanceof NotFound) return null;
  const hit = KNOWN.find(([, m]) => (typeof m === 'string' ? e.message === m : m.test(e.message)));
  if (hit) return hit[0];
  return e instanceof Invalid ? 'invalid' : null;
}

// What the page shows for ?error=. Only my own text ever comes back.
export function errorText(code: string | string[] | undefined): string | null {
  if (code === undefined) return null;
  return typeof code === 'string' && Object.hasOwn(TEXT, code) ? TEXT[code] : GENERIC;
}

// A save that loses a race three times, GitHub being down, or a bad input
// goes back to the page with a message instead of an error screen. I
// redirect outside the catch, the way Next asks. The code goes before any
// #anchor so the page still scrolls to the right night. When the save works
// I hand back whatever it answered.
export async function orBack<T>(path: string, f: () => Promise<T>): Promise<T> {
  let code: string | null = null;
  let result!: T;
  try {
    result = await f();
  } catch (e) {
    code = errorCode(e);
    if (!code) throw e;
  }
  if (!code) return result;
  const [to, hash] = path.split('#');
  redirect(`${to}${to.includes('?') ? '&' : '?'}error=${code}${hash === undefined ? '' : `#${hash}`}`);
}

// The recipe editor gets its answer back directly rather than through a
// link, so it can have the store's own words. Null means a real fault.
export function storeErrorMessage(e: unknown): string | null {
  return e instanceof Invalid || e instanceof NotFound || e instanceof SaveConflict || e instanceof StorageUnavailable
    ? e.message
    : null;
}
