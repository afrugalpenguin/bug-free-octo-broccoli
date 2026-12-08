// Gives every run a fresh copy of data/, so the tests' swaps and recipes
// land in the copy and never in the real files. It runs as part of the
// webServer command because Playwright starts the server before its global
// setup.
import { cpSync, rmSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';

// I refuse to run unless the copy's path ends in .data/e2e/data, so a typo
// in the config can't turn this into a wipe of something else. It deletes
// the e2e folder above the copy.
const dir = process.env.PLAN_DATA_DIR ? resolve(process.env.PLAN_DATA_DIR) : '';
if (dir.split(sep).slice(-3).join('/') !== '.data/e2e/data') {
  throw new Error(`PLAN_DATA_DIR has to end in .data/e2e/data, not ${JSON.stringify(process.env.PLAN_DATA_DIR ?? '')}`);
}
rmSync(dirname(dir), { recursive: true, force: true });
cpSync(join(process.cwd(), '..', 'data'), dir, { recursive: true });
