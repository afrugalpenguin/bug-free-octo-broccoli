// Gives every run a fresh copy of data/, so the tests' swaps and recipes
// land in the copy and never in the real files. It runs as part of the
// webServer command because Playwright starts the server before its global
// setup.
import { cpSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';

const dir = process.env.PLAN_DATA_DIR;
// I refuse to run without the copy's path, so a typo in the config can't
// turn this into a wipe of something else.
if (!dir) throw new Error('PLAN_DATA_DIR is not set');
rmSync(dirname(dir), { recursive: true, force: true });
cpSync(join(process.cwd(), '..', 'data'), dir, { recursive: true });
