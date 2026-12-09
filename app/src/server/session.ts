// Are you signed in? Every page and every server action asks. The answer is
// a cookie I signed when the passphrase was right; see passphrase.ts.

import 'server-only';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { cache } from 'react';
import { authConfig, SESSION_COOKIE, sessionValid } from './passphrase';

export const isSignedIn = cache(async () => {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  return !!token && sessionValid(authConfig(), token);
});

// For pages: send anyone not signed in to the sign-in page.
export async function requireSignedIn() {
  if (!(await isSignedIn())) redirect('/sign-in');
}

// For server actions: throw rather than redirect, so a forged POST gets
// nothing back. The proxy checks first, but I don't rely on it alone.
export async function signedInOrThrow() {
  if (!(await isSignedIn())) throw new Error('Not signed in');
}
