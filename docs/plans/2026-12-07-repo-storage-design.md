# Household web app: the repo as storage, no database

Issue #74, PR #75. Agreed 2026-12-07. This replaces the database, the sign-in
and the source-of-truth decision in
[the first design](2026-11-29-household-web-app-design.md). Everything else in
that design still stands.

## Why

With a database, `data/*.json` gets imported once and then the app and the
files drift apart. My usual way of working (editing the JSON, `calc.mjs`, the
Pages planner) would stop reaching the app. Using the repo as storage keeps
one copy of the data. It also means no Neon, no seed, no migrations and
nothing to back up, and git history records every change.

## Decisions

| # | Question | Decision |
|---|---|---|
| 1 | Source of truth | `data/*.json` on `main`, the same files as now. The app reads and commits them through the GitHub API |
| 2 | Swaps | A new file, `data/swaps.json`: a list of `{week, day, recipeId, potPolicy, at}`. `at` is the date of the swap, kept for the week page's "Swapped 7 Dec". Restoring a night removes its entry |
| 3 | Basket ticks | On each phone, in `localStorage`. Not shared and never committed |
| 4 | Settings | Delivery day, anchor date, cycle and week start live in a cookie on each phone, falling back to `scaffold.defaults`. This is how the Pages planner already handles them |
| 5 | Sign-in | One shared passphrase. No Google, no Resend, no Better Auth |
| 6 | Branch | The app commits straight to `main`. A data branch would split the data in two again |
| 7 | Pages | A GitHub Action rebuilds `docs/` when `data/**` changes. Pages shows new and edited recipes, but not swaps: `build.mjs` doesn't know about them, and porting the swap logic back isn't worth it while Pages is due to be retired |

## Storage

`store.ts` keeps its functions, but they take a file store instead of a
database. The file store is a small interface with two backends:

- **GitHub** (on Vercel). It reads files with the contents API, cached for a
  few seconds so moving between pages stays quick. It writes by reading the
  file, applying the change and committing with the SHA it read. If GitHub
  rejects a stale SHA, it re-reads, re-applies the one change and tries again,
  up to 3 times.
- **Local disk** (dev and tests). It reads and writes the `data/` folder in the
  working copy, so `npm run dev` needs no token and a test run can't commit to
  the real repo.

The server only ever writes to a fixed list of files: the five existing ones
and `swaps.json`. It never builds a path from anything the phone sends.

Commit messages pass the `commit-msg` hook format, for example
`feat(swaps): week 2 tue to chilli` or `feat(recipes): add lentil dahl`.

## Sign-in

- The passphrase is in `APP_PASSPHRASE`. The app refuses to start unless it is
  at least 4 words, because without a database it can't count failed attempts
  reliably.
- Every attempt waits 1 second. The passphrase is compared in constant time.
- A match sets a cookie signed with `SESSION_SECRET`: `HttpOnly`, `Secure`,
  `SameSite=Lax`, lasting 180 days. Changing either secret signs us both out.
- Middleware sends every route except `/sign-in` to sign-in when the cookie is
  missing or invalid. Every server action checks the cookie itself as well.
- With one shared passphrase the app can't tell us apart, so nothing records
  who made a change. Commits show as me, because it's my token.

## GitHub token

A fine-grained token with Contents read and write on this repo only, in
`GITHUB_TOKEN`. It has an expiry date, so it needs renewing (noted in the
README). Vercel needs `APP_PASSPHRASE`, `SESSION_SECRET`, `GITHUB_TOKEN`, the
repo name and the branch.

## Errors

- Still conflicting after 3 tries: "Someone else just changed this, try
  again", and the form keeps what was typed.
- GitHub down or the token expired: the page says so plainly.
- The build never contacts GitHub, the same rule as for the database.

## Pages Action

`.github/workflows/rebuild-pages.yml` runs on pushes to `main` that touch
`data/**`. It runs `tools/build.mjs` and, if `docs/` changed, commits it as
`build(docs): rebuild after data change`. It only triggers on `data/` and
only commits `docs/`, so it can't set itself off.

## Testing

- Store tests run against the local-disk backend, with the same coverage as
  now: swaps, restore, a clashing recipe ID and saving a food.
- The GitHub backend is tested against a fake API: a stale SHA then a
  successful retry, giving up after 3 tries, and a missing file.
- Sign-in: wrong passphrase, tampered cookie, expired cookie, and a server
  action called without a cookie.
- The existing engine and view tests pass unchanged, and the Playwright e2e
  tests run against the local-disk backend.

## What changed while building

Agreed as I went, and already in the code:

1. **422 from GitHub.** GitHub uses 422 for plain bad requests as well as
   for "you needed a sha". I only treat it as a conflict when creating a file
   (no sha sent) and GitHub's message mentions the sha. Any other 422 is an
   error with GitHub's message, not a retry.
2. **Saves that change nothing make no commit.** If a change gives back the
   file as it was, nothing is written, and no file is created just to hold
   nothing.
3. **A broken `swaps.json`** reads as no swaps, so the pages still work, but
   blocks any swap or restore until I fix it by hand. Saving over it would
   lose whatever was in it. The same goes for a file with one bad entry:
   pages skip that entry, but saves are blocked until I fix it.
4. **The session key folds in the passphrase.** Cookies are signed with a key
   made from `SESSION_SECRET` and a hash of the normalised passphrase, so
   changing either secret signs us both out. Fixing the passphrase's case or
   spacing doesn't.
5. **`?error=` carries codes, never text.** A failed save redirects with a
   short code, and the page shows my wording for it. Text from the link is
   never shown, so nobody can craft a link that puts their words on our page.
6. **The error boundary is at the root,** not in `(app)`, because the `(app)`
   layout loads the plan and an `error.tsx` doesn't catch its own segment's
   layout. Its wording is general enough to cover sign-in too.
7. **Bad sign-in settings.** `instrumentation.ts` checks `APP_PASSPHRASE` and
   `SESSION_SECRET` as the server starts. Rather than exiting, the server
   stays up and every request fails until the settings are fixed. The build
   still needs no secrets.
8. **Swaps carry an `at` date** (decision 2), for "Swapped 7 Dec" on the week
   page.
9. **ID and key checks.** Recipe and food ids end up as keys in the files,
   so `plan-store.ts` checks each one again (`checkKey`), even though the
   server actions already have: lower-case letters, digits and `_`, starting
   with a letter or digit, so never a `_note` or `__proto__`, and never a
   name `Object.prototype` already has. Weeks and days must be ones the rota
   has.

## What goes

Neon, Drizzle, the schema and migrations, PGlite, the seed script, Better Auth
and the shared basket ticks.
