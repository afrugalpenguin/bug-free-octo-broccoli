// Wipes the end-to-end database before the server seeds it. It runs as part
// of the webServer command because Playwright starts the server before its
// global setup, and a wipe there would pull the database out from under it.
import { mkdirSync, rmSync } from 'node:fs';
import { dirname } from 'node:path';

const dir = dirname(process.env.PGLITE_DIR);
rmSync(dir, { recursive: true, force: true });
mkdirSync(dir, { recursive: true });
