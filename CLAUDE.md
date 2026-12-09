# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

A family meal planner: a four-week dinner rotation (two cycles), Saturday batch
cook, shopping basket and macros, all generated from the JSON in `data/`. It has
two front ends that read the same data:

- **The Pages planner**: plain Node scripts in `tools/` that build one static
  page, `docs/index.html`, served by GitHub Pages from `main`.
- **The household app** in `app/`: a Next.js site that adds dinner swaps and a
  recipe bank, and saves by committing to `data/*.json` on `main`. There is no
  database.

The week runs **Friday to Thursday**, anchored to delivery day. `SYSTEM-SPEC.md`
is the original specification; `docs/plans/` holds the design docs for later
features (app: `2026-11-29-household-web-app-design.md`, storage:
`2026-12-07-repo-storage-design.md`).

## Commands

Planner (repo root, no `npm install`; the scripts only import `node:` modules):

```sh
node tools/calc.mjs              # macro table for every recipe
node tools/audit.mjs             # check data/ against itself (FAIL must be fixed; WARN needs judgement)
node tools/build.mjs             # regenerate docs/index.html
node tools/test-recipe-mode.mjs  # tests the built page, so build first
node tools/test-week-macros.mjs  # build first
node tools/test-publish.mjs      # pure decision logic of publish.mjs
node tools/publish.mjs [--dry-run] ["type(scope): msg"]  # audit, build, test, commit and push to main
```

`publish.mjs` pushes straight to `main` on purpose (data changes only); don't
use it for code changes.

App (`cd app`):

```sh
npm run dev                      # needs .env.local from .env.example (APP_PASSPHRASE >= 4 words, SESSION_SECRET >= 32 chars)
npm run lint
npm test                         # vitest, src/**/*.test.ts
npx vitest run src/lib/plan/swaps.test.ts      # one file
npx vitest run -t "macros match calc.mjs"      # by test name
npm run e2e                      # Playwright on a Pixel 7 viewport, port 3124
npx playwright test e2e/recipes.spec.ts        # one spec
npm run build
```

Next.js here is 16.x with breaking changes from older versions: read
`app/AGENTS.md` and the guides in `app/node_modules/next/dist/docs/` before
writing Next code. Middleware is `src/proxy.ts` (exported `proxy`), not
`middleware.ts`. The React Compiler is on.

## Data model

`data/foods.json` (McCance and Widdowson, per 100g) and `data/products.json`
(things M&W lacks; `foods.json` wins on a clash) are merged into one food
lookup. `recipes.json` holds every recipe, `rotation.json` which recipe fills
which week/day/slot, `scaffold.json` what happens every week (including the
Saturday `cook_order`). The app adds `swaps.json` when the first swap is saved.
Keys starting with `_` are notes and are dropped on load.

Each ingredient has a `food` key, `grams`, a `display` string and an `aisle`.
Two flags split buying from eating, and macros and the basket read them in
opposite directions:

- `basketOnly`: bought here, not eaten here (the whole roast chicken).
- `macroOnly`: eaten here, bought elsewhere (Monday's leftover chicken).

`from` pulls whole portions out of another recipe's pot; the basket does not
follow `from`, because the pot is already bought at full size. A recipe with
`alias` points at another and can't be swapped in.

Nothing on the page is typed by hand: change `data/`, rebuild, and macros,
basket and cook-through follow.

## App architecture (`app/src`)

- `lib/plan/`: the engine. A TypeScript port of `tools/calc.mjs` and the pure
  parts of `tools/build.mjs`, plus swaps and the shortfall ("buys what it eats")
  check. Pure: it never touches files. **`parity.test.ts` runs the real
  `tools/*.mjs` beside the port and expects identical macros, baskets and
  cook-throughs for every week and cycle**, so a change to the maths in
  `tools/` has to be made in `lib/plan/` too (and the other way round).
- `lib/import/`: turning a link (schema.org JSON-LD via `safe-fetch.ts`, which
  guards against SSRF), pasted text or typed lines into ingredients matched to a
  food and a weight.
- `server/files/`: the `FileStore`. `fileStoreFromEnv` picks GitHub when
  `GITHUB_TOKEN` is set, refuses to run on Vercel without it, and otherwise uses
  disk at `PLAN_DATA_DIR` or `../data`. `update.ts` is the save loop: read
  fresh, apply one change, write with the sha, retry up to 3 times on conflict,
  skip no-op saves.
- `server/plan-store.ts`: every read and write of the plan. Each function names
  its own file; nothing takes a path from the client, and ids are checked
  against `SAFE_KEY` and `Object.prototype` before becoming JSON keys.
- `server/context.ts`: `pageContext()` (signed-in check, plan with swaps
  applied, per-phone settings cookie, today's slot) and `parseWeek`/`parseCycle`
  for route params.
- Auth: one shared passphrase (`server/passphrase.ts`, `session.ts`). The proxy
  redirects every page except sign-in and static icons; **every server action in
  `app/actions.ts` and `app/recipe-actions.ts` calls `signedInOrThrow()` again
  and validates its inputs against what exists.**
- Errors from actions travel back as a short code in the query string, mapped
  to fixed text in `server/action-errors.ts`; never render text from the URL.
- Basket ticks and settings live on each phone (cookie/local storage), never in
  `data/`.

Tests load the real `data/` through the disk store (`src/test/data.ts`). The e2e
run copies `data/` to `app/.data/e2e` and blanks `GITHUB_TOKEN`/`VERCEL`, so it
never touches the real files. Running `npm run dev` without a token **does**
write to the real `../data`; undo with `git checkout -- data` and
`git clean -f data`, or point `PLAN_DATA_DIR` at a copy.

## Deployment and automation

- Pages serves `docs/` from `main`. `.github/workflows/rebuild-pages.yml`
  rebuilds `docs/` when `data/` (other than `swaps.json`) changes on `main`, so
  app saves reach the Pages planner.
- The app deploys on Vercel with Root Directory `app` and an Ignored Build Step
  that skips builds when nothing under `app/` changed. Its secrets are scoped to
  Production only, so previews never commit to `main`.
- Because the app and the workflow commit to `main`, branches that touch
  `data/` or `docs/` often need a rebase; rebuild `docs/index.html` rather than
  hand-merge it.

## Conventions

- Code comments are written in the first person ("I check...", "I skip..."),
  saying who decided and why. Match that.
- Commit subjects follow `type(scope): description`, scope required, max 72
  characters (enforced by a global commit-msg hook; `publish.mjs` mirrors it).
- `tools/week2-useup.mjs` and `docs/week2-freezer.html` are a one-off and not
  part of the build. `tools/rebuild-foods-from-mw.py` regenerates `foods.json`
  from the M&W spreadsheet, which is gitignored under `data/reference/`.
