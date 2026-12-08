import { defineConfig, devices } from '@playwright/test';
import { join } from 'node:path';

// End-to-end runs on a phone-sized screen against its own copy of data/, in
// the gitignored .data folder, so the tests' saves never touch the real files.
export const E2E_DIR = join(__dirname, '.data', 'e2e');
export const E2E_DATA = join(E2E_DIR, 'data');
export const PASSPHRASE = 'correct horse battery staple';
const PORT = 3124;

export default defineConfig({
  testDir: './e2e',
  workers: 1,
  timeout: 60_000,
  use: { ...devices['Pixel 7'], baseURL: `http://localhost:${PORT}`, trace: 'retain-on-failure' },
  webServer: {
    command: `node e2e/reset.mjs && npx next dev -p ${PORT}`,
    url: `http://localhost:${PORT}/sign-in`,
    timeout: 180_000,
    reuseExistingServer: false,
    env: {
      PLAN_DATA_DIR: E2E_DATA,
      APP_PASSPHRASE: PASSPHRASE,
      SESSION_SECRET: 'e2e-only-secret-e2e-only-secret-e2e-only',
      // I blank these rather than leave them out, so a token or VERCEL in my
      // shell can't send the tests' saves to GitHub. Next only fills a
      // variable from .env.local when it is undefined, so a blank one here
      // also wins over .env.local.
      GITHUB_TOKEN: '',
      VERCEL: '',
    },
  },
});
