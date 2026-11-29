// Sign-in. Two ways in, Google and an emailed link, and both are shut to
// anyone whose email is not in ALLOWED_EMAILS. This is a two-person app; I
// would rather a stranger get nothing at all than an empty account.

import { appendFileSync } from 'node:fs';
import { betterAuth } from 'better-auth';
import { APIError } from 'better-auth/api';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { nextCookies } from 'better-auth/next-js';
import { magicLink } from 'better-auth/plugins/magic-link';
import { getDb } from '@/db';
import * as schema from '@/db/schema';

export function allowedEmails() {
  return (process.env.ALLOWED_EMAILS ?? '')
    .split(',').map(e => e.trim().toLowerCase()).filter(Boolean);
}

export const isAllowed = (email: string | null | undefined) =>
  !!email && allowedEmails().includes(email.trim().toLowerCase());

async function sendLink(email: string, url: string) {
  // The end-to-end tests read the link from a file instead of an inbox. Never
  // set outside tests.
  if (process.env.E2E_LINK_FILE && process.env.NODE_ENV !== 'production') {
    appendFileSync(process.env.E2E_LINK_FILE, `${email} ${url}
`);
    return;
  }
  const key = process.env.RESEND_API_KEY;
  if (!key) {
    // Local dev has no mail server, so the link goes to the terminal.
    console.log(`\n[sign-in] link for ${email}:\n${url}\n`);
    return;
  }
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: process.env.MAIL_FROM ?? 'Food Diary <onboarding@resend.dev>',
      to: email,
      subject: 'Your sign-in link',
      text: `Tap to sign in to the food diary:\n\n${url}\n\nThe link works once and expires in 10 minutes.`,
    }),
  });
  if (!res.ok) throw new Error(`Could not send the sign-in email (${res.status})`);
}

const google = process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET
  ? { google: { clientId: process.env.GOOGLE_CLIENT_ID, clientSecret: process.env.GOOGLE_CLIENT_SECRET } }
  : undefined;

export const googleEnabled = Boolean(google);

// Built on first use rather than at import, so a build never opens the
// database just by loading this file.
function makeAuth() {
  return betterAuth({
  database: drizzleAdapter(getDb(), {
    provider: 'pg',
    schema: { user: schema.user, session: schema.session, account: schema.account, verification: schema.verification },
  }),
  socialProviders: google,
  session: { expiresIn: 60 * 60 * 24 * 60, updateAge: 60 * 60 * 24 },
  databaseHooks: {
    user: {
      create: {
        before: async u => {
          if (!isAllowed(u.email)) throw new APIError('FORBIDDEN', { message: 'This app is private.' });
          return { data: u };
        },
      },
    },
  },
  plugins: [
    magicLink({
      expiresIn: 60 * 10,
      // Strangers get the same "check your email" screen as us, and no email.
      sendMagicLink: async ({ email, url }) => { if (isAllowed(email)) await sendLink(email, url); },
    }),
    nextCookies(),
  ],
  });
}

let instance: ReturnType<typeof makeAuth> | null = null;
export const getAuth = () => (instance ??= makeAuth());
