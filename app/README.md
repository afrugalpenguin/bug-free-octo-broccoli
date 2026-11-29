# Food Diary app

The household version of the planner: the same four-week rota, basket and
Saturday cook-through, plus dinner swaps, a recipe bank we can add to, and
basket ticks shared between our phones. It is a website, so it works in any
phone browser and can go on the home screen. Design: `../docs/plans/2026-11-29-household-web-app-design.md`.

## Running it locally

```sh
cd app
npm install
cp .env.example .env.local      # then fill in BETTER_AUTH_SECRET and ALLOWED_EMAILS
npm run db:seed                 # imports ../data/*.json into a local database, once
npm run dev
```

With no `DATABASE_URL`, the database is PGlite (real Postgres running in the
Node process) under `app/.data/pglite`, so there is no server to install. With
no `RESEND_API_KEY`, sign-in links are printed in the terminal instead of
emailed.

## Tests

```sh
npm test          # unit: engine parity with tools/calc.mjs and build.mjs, swaps, store, import
npm run e2e       # end to end on a phone-sized screen, against its own throwaway database
```

The parity tests run the planner's own code from `../tools` next to the
TypeScript port and expect identical macros, baskets and cook-throughs for
every week and cycle.

## Deploying (Vercel + Neon)

1. **Neon:** create a project and copy its connection string.
2. **Vercel:** import this repo, and set **Root Directory** to `app`.
3. **Environment variables** in Vercel:
   - `DATABASE_URL`: the Neon connection string
   - `BETTER_AUTH_SECRET`: `openssl rand -base64 32`
   - `BETTER_AUTH_URL`: the site's URL, e.g. `https://food-diary.vercel.app`
   - `ALLOWED_EMAILS`: both of our addresses, comma-separated
   - Optional `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET`, with the redirect URI
     `<BETTER_AUTH_URL>/api/auth/callback/google`
   - Optional `RESEND_API_KEY` and `MAIL_FROM` to email sign-in links. Without
     these, email sign-in on the live site will not deliver, so set up at
     least one of Google or Resend.
4. **Database, once,** from this folder with `DATABASE_URL` pointing at Neon:
   `npm run db:seed`. It migrates, then imports `../data/*.json`. It refuses to
   import a second time, because after that the database is the source of
   truth.
5. **Each schema change:** `npm run db:generate`, commit the migration, then
   `npm run db:migrate` against Neon.

The first of us to sign in becomes the household's owner, and the second joins
it.

## How it fits together

- `src/lib/plan/`: the engine. A port of `tools/calc.mjs` and the pure parts of
  `tools/build.mjs`, plus swaps (`swaps.ts`) and the "buys what it eats" check
  (`shortfall.ts`). It never touches the database.
- `src/lib/import/`: reading a recipe from a link, pasted text or typed lines,
  and matching each ingredient to a food and a weight.
- `src/server/`: auth, the session-to-household lookup, and `store.ts`, where
  every query takes the household id from the session.
- `src/app/`: pages and server actions.
