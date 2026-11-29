import { defineConfig, devices } from '@playwright/test';
import { join } from 'node:path';

// End-to-end runs on a phone-sized screen against its own throwaway database,
// so it never touches the one in .data/pglite.
export const E2E_DIR = join(__dirname, '.data', 'e2e');
export const LINK_FILE = join(E2E_DIR, 'links.txt');
const PORT = 3124;

export default defineConfig({
  testDir: './e2e',
  workers: 1,
  timeout: 60_000,
  use: { ...devices['Pixel 7'], baseURL: `http://localhost:${PORT}`, trace: 'retain-on-failure' },
  webServer: {
    command: `node e2e/reset.mjs && npm run db:seed && npx next dev -p ${PORT}`,
    url: `http://localhost:${PORT}/sign-in`,
    timeout: 180_000,
    reuseExistingServer: false,
    env: {
      PGLITE_DIR: join(E2E_DIR, 'db'),
      E2E_LINK_FILE: LINK_FILE,
      BETTER_AUTH_URL: `http://localhost:${PORT}`,
      BETTER_AUTH_SECRET: 'e2e-only-secret-e2e-only-secret-e2e-only-secret',
      ALLOWED_EMAILS: 'her@example.com,him@example.com',
      DATABASE_URL: '',
    },
  },
});
