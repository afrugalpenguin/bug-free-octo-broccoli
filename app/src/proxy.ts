// Sends anyone without a valid session cookie to /sign-in before a page
// renders. Server actions are POSTs to the page they sit on, so this covers
// them too, but they check the cookie again themselves.
//
// If APP_PASSPHRASE or SESSION_SECRET is missing or too weak, authConfig()
// throws. I let it: the request fails with a 500 rather than going through.

import { NextResponse, type NextRequest } from 'next/server';
import { authConfig, SESSION_COOKIE, sessionValid } from './server/passphrase';

export function proxy(req: NextRequest) {
  const token = req.cookies.get(SESSION_COOKIE)?.value;
  if (token && sessionValid(authConfig(), token)) return NextResponse.next();
  return NextResponse.redirect(new URL('/sign-in', req.url));
}

export const config = {
  // Everything except sign-in, Next's own files, the manifest and the icons.
  // I list the public files by exact name, ending in $, so a page path that
  // merely starts with one of them or ends in .png still gets checked.
  // Next fetches sign-in's data as /sign-in.rsc or /sign-in.segments/..., and
  // if I sent those to /sign-in too they could loop, so I let them through.
  // webpack-hmr is the dev server's live reload, which holds no data.
  matcher: [
    '/((?!_next/static/|_next/image|_next/webpack-hmr|(?:sign-in(?:\\.rsc|\\.segments/.*)?|favicon\\.ico|manifest\\.webmanifest|icon-192\\.png|icon-512\\.png|apple-touch-icon\\.png)$).*)',
  ],
};
