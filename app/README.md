# Food Diary app

The household version of the planner: the same four-week rota, basket and
Saturday cook-through, plus dinner swaps and a recipe bank we can add to. It
is a website, so it works in any phone browser and can go on the home screen.
There is no database: the app reads and saves the same `data/*.json` files
as the rest of the repo. Designs:
`../docs/plans/2026-11-29-household-web-app-design.md` and
`../docs/plans/2026-12-07-repo-storage-design.md`.

## Running it locally

```sh
cd app
npm install
cp .env.example .env.local      # then fill in APP_PASSPHRASE and SESSION_SECRET
npm run dev
```

- `APP_PASSPHRASE`: at least 4 words. Pick 4 random words rather than a
  phrase.
- `SESSION_SECRET`: at least 32 characters, e.g. `openssl rand -base64 32`.

With no `GITHUB_TOKEN`, the app reads and writes the real `../data` folder,
so anything I save locally shows up in `git status`. If I didn't mean to keep
it, `git checkout -- data` from the repo root undoes edits, and
`git clean -n data` then `git clean -f data` removes new files such as
`data/swaps.json`. To keep the real files out of it altogether, I copy
`data/` somewhere and point `PLAN_DATA_DIR` at the copy.

## Tests

```sh
npm test          # unit: engine parity with tools/calc.mjs and build.mjs, swaps, store, sign-in
npm run e2e       # end to end on a phone-sized screen
```

The parity tests run the planner's own code from `../tools` next to the
TypeScript port and expect identical macros, baskets and cook-throughs for
every week and cycle.

`npm run e2e` makes a fresh copy of `data/` under `app/.data/e2e` each run and
saves only there, with its own passphrase and no GitHub token, so it never
touches the real files or the repo.

## Deploying (Vercel)

1. **GitHub token:** a fine-grained token with access to this repo only,
   **Contents: read and write**, and an expiry date. I put a reminder in the
   calendar to renew it before it runs out.
2. **Vercel:** import this repo, and set **Root Directory** to `app`.
3. **Environment variables** in Vercel, each scoped to **Production** only:
   - `APP_PASSPHRASE`: 4 or more random words
   - `SESSION_SECRET`: `openssl rand -base64 32`
   - `GITHUB_TOKEN`: the token from step 1
   - `GITHUB_REPO`: `afrugalpenguin/bug-free-octo-broccoli`
   - `GITHUB_BRANCH`: `main`

   `GITHUB_TOKEN` above all must not reach Preview: a preview deployment of
   any branch would otherwise commit to `main` with my token. Without the
   variables a preview just shows the error page, which is fine.
4. **Ignored Build Step:** in the project's Git settings, set the Ignored
   Build Step to a custom command:

   ```sh
   git diff --quiet HEAD^ HEAD -- .
   ```

   It runs in `app/`, so it skips the build when nothing under `app/`
   changed. Without it, every save the app commits to `data/` would redeploy
   the app. The app reads `data/` from GitHub as it runs, so those commits
   need no deploy. (Vercel also has a "skip unaffected projects" setting, but
   as far as I know that is for workspace monorepos, so I use the command.)

If `APP_PASSPHRASE` or `SESSION_SECRET` is missing or too weak, every request
fails until I fix the setting. On Vercel without `GITHUB_TOKEN` (or
`GITHUB_REPO`), every page after sign-in shows the error page, whose small
print points at the app's settings on Vercel. It never falls back to writing
to a disk that gets thrown away.

**When the token expires,** saves fail with a message saying GitHub refused
the token and it may have expired, and pages that need GitHub show an error.
I make a new token the same way, replace `GITHUB_TOKEN` in Vercel and
redeploy.

## How saving works

- Each save is a commit to `main` that changes one of the `data/*.json`
  files, with a message in the usual `type(scope): description` form. A save
  that changes nothing makes no commit.
- If one of us saved the same file in between, the app reads it again and
  re-applies the change, up to 3 times. After that it says "Someone else just
  changed this, try again."
- Swaps live in `data/swaps.json`. Putting a night back removes its entry.
- Basket ticks and settings (delivery day, anchor date, cycle, week start)
  are kept on each phone, not shared and never committed.
- Commits show as me, because it's my token. With one shared passphrase the
  app can't tell us apart anyway.
- The app commits to `main`, so a local branch that touches `data/` may need
  a rebase.

## Security notes

- Changing `APP_PASSPHRASE` or `SESSION_SECRET` signs every phone out. It's
  the only way to revoke a session: signing out clears the cookie on that
  phone, but a copied cookie stays valid until it expires (180 days).
- Every sign-in attempt waits 1 second, but that doesn't slow down guesses
  made in parallel, and without a database there's nothing counting failed
  attempts. That's why the passphrase has to be 4 or more random words.

## Pages

`.github/workflows/rebuild-pages.yml` rebuilds `docs/` whenever `data/`
changes on `main`, so the Pages planner picks up new and edited recipes. It
doesn't show swaps: `tools/build.mjs` doesn't know about `swaps.json`. The
Action only runs once it is on `main`, so it does nothing until this branch
is merged.

## How it fits together

- `src/lib/plan/`: the engine. A port of `tools/calc.mjs` and the pure parts of
  `tools/build.mjs`, plus swaps (`swaps.ts`) and the "buys what it eats" check
  (`shortfall.ts`). It never reads or writes files.
- `src/lib/import/`: reading a recipe from a link, pasted text or typed lines,
  and matching each ingredient to a food and a weight.
- `src/server/files/`: the file store and its two backends, GitHub (on Vercel)
  and the local `data/` folder (dev and tests), plus the read, change and
  retry loop for saves.
- `src/server/plan-store.ts`: every read and write of the plan. Each function
  knows which file it touches; nothing takes a path from the phone.
- `src/server/settings.ts`: the per-phone settings cookie.
- `src/server/passphrase.ts` and `session.ts`, with `src/proxy.ts`: sign-in.
  The proxy sends every page except sign-in to sign-in without a valid
  cookie, and every server action checks the cookie again.
- `src/app/`: pages and server actions.
