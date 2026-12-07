# Household web app: recipe bank, dinner swaps, add recipes

Issue #74. Agreed 2026-11-29.

**Changed 2026-12-07:** the app now uses the repo as storage instead of a
database, with a shared passphrase for sign-in. See
[the repo storage design](2026-12-07-repo-storage-design.md). Decisions 3, 4
and 10 below, and the storage and auth notes, are replaced by it.

## Why

The planner is a static page I rebuild from JSON. My wife needs to use it, not
just read it: browse the recipe bank, swap dinners in and out of the rota, and
add a recipe she finds anywhere. That means a real app with logins and a
database. It is still a website, so it works on any phone and goes on the home
screen. No app-store app.

## Decisions

| # | Question | Decision |
|---|---|---|
| 1 | Platform | Its own web app, not the diary and not a native app |
| 2 | Where | `app/` in this repo, Vercel root set to `app/` |
| 3 | Stack | Next.js (App Router), Drizzle, Neon Postgres, Better Auth. PGlite for local dev and tests |
| 4 | Who | Two logins (me and my wife) on an email allowlist, one shared household |
| 5 | Swap scope | A dinner in the rota, kept until changed back. Not one-off weeks, not lunches |
| 6 | Linked dinners | Follow the links, and preview everything that changes before saving |
| 7 | Freed pot portions | **Bank them.** Portions a swap frees go to the freezer by default; shrinking the pot is an explicit choice. Always prioritise banking food |
| 8 | Recipe bank | Browse, add and edit in the app |
| 9 | Adding recipes | From a link (schema.org `Recipe`), pasted text, or typed. Plain code first. An AI model reading text and photos comes later |
| 10 | Source of truth | The database. `data/*.json` is imported once. The planner on Pages stays live until the app is at parity, then redirects |

## Architecture

- **Engine** (`app/src/lib/plan/`): a TypeScript port of `calc.mjs` and the
  pure parts of `build.mjs`. Every function takes a `Plan`
  (`{foods, recipes, rotation, scaffold}`) and returns data, never HTML. It
  has no database calls, so tests feed it the JSON directly.
- **Parity tests** run the planner's own code (`tools/calc.mjs`, and
  `tools/build.mjs` in a scratch copy) next to the engine, so the two cannot
  quietly disagree.
- **Storage.** Recipes, foods and the rotation are stored as validated JSON
  documents (`jsonb`) in their own tables, in the same shape as the files. I
  chose this over normalised ingredient tables because the engine already
  speaks that shape, and a recipe is always read and written whole. Swaps
  are rows of their own, so the rota default is never overwritten.
- **Swaps are applied, not stored into the rota.** `applySwaps(plan, swaps)`
  returns a new plan, and every view runs on that. Restoring a dinner just
  deletes its swap row.
- **Auth.** Better Auth with Google and an emailed magic link, gated on
  `ALLOWED_EMAILS`. The household always comes from the session, never from
  the request.

## Swap rules

The rota's linked dinners, and what a swap does to each:

| Night | Normally | Swapping it in for recipe Y |
|---|---|---|
| Mon-Wed | a dinner, maybe portions `from` a pot | Y is cooked that night and bought. If the old dinner took portions from a pot, those portions go to the freezer (or the pot shrinks, if chosen) |
| Thu | the freezer bag | The bag is still made and banked. Y is cooked that night and bought |
| Fri | pizza night | Pizza leaves the basket. Y is cooked and bought |
| Sat | the traybake, cooked in the session | Y takes the traybake's place in the session and the basket |
| Sun | the roast | Y replaces the roast in the basket and in the night-before step |

After any swap, the preview runs the audit's "buys what it eats" check on the
swapped week. That catches the implicit links: swap Sunday's roast, and
Monday's fajita bowls are flagged as needing roast chicken nobody buys any
more. She can swap those too, or keep the shortfall on the list.

## Adding a recipe

One form: name, source, serves, ingredients, method, notes. It can be filled
from a link (schema.org `Recipe` JSON-LD), from pasted text (a line parser for
quantity, unit and food), or by hand. Each ingredient line is matched against
the food table with grams, and anything uncertain is highlighted. Recipes with
unmatched lines save as "needs checking": they can be swapped in, but show no
macros until finished.

The link import fetches http(s) only, with a timeout and a size cap, and
refuses private and loopback addresses.

## Build order

1. Foundation: `app/` scaffold, schema, import, PGlite, auth.
2. Engine port with parity tests.
3. Read-only views: week menu, basket, Saturday cook-through, recipes, bank, Today.
4. Dinner swaps with the preview.
5. Add and edit recipes.
6. Shared basket ticks and household settings.
7. Later: AI reading pasted text and photos, swapping whole cooks, recipe
   mode, retiring Pages.

## Decided while building (2026-11-29)

- **Swapped-in dinners feed four.** A recipe is made in whole batches until
  it covers four portions (a serves-2 recipe is made x2), and anything over
  four goes in the freezer. Most bank recipes serve 2, so without this a swap
  would buy half a dinner.
- **Freed portions are banked; the pot stays full size.** Swapping Tuesday's
  chilli leaves the pot at 12 with 8 to the freezer. "Make less instead" is
  the explicit alternative on the preview.
- **Saturday.** If the traybake also feeds the boxes or the freezer (week 4's
  meatballs), it is still made and tonight's share is banked. Otherwise the
  new dinner takes its place in the session.
- **Thursday.** The freezer bag is still made and goes in the bank.
- **New foods come off a packet label** (per 100g). Searching the bundled
  McCance & Widdowson tables is not built: the dataset is not in the repo.
- **Unmatched ingredient lines** are stored on the recipe as
  `unmatched_lines` and the recipe is marked `incomplete` ("needs checking").
- Every slot-based day name follows the delivery day, and Today counts
  calendar dates, not timestamps (PARITY.md Q1 and Q4).

## Still open

- Deploying: Neon, Vercel, and Google or Resend for sign-in need setting up
  (app/README.md).
- An AI model reading pasted text and photos (step 7).
- The link importer checks DNS before fetching but does not pin the address,
  so DNS rebinding is still possible. It only fetches when one of us asks.
- Food names show as their keys (`olive_oil`) in the editor.
- Swapping whole cooks, recipe mode (wake lock), and retiring Pages.
