import { defineConfig, devices } from '@playwright/test';
import { E2E_PORT, buildAppEnv } from './tests/e2e/support/env';

const baseURL = `http://localhost:${E2E_PORT}`;

export default defineConfig({
  testDir: './tests/e2e',
  testMatch: '**/*.spec.ts',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL,
    viewport: { width: 1440, height: 900 },
    trace: 'on-first-retry',
    acceptDownloads: true,
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } } }],
  // The DB must be rebuilt before the server boots (Playwright starts webServer
  // before globalSetup), so the deterministic bootstrap is chained into the
  // command: fresh .e2e-data/e2e.db + isolated storage -> production build -> start.
  webServer: {
    command: `npx tsx tests/e2e/support/prepare.ts && npx next build && npx next start -p ${E2E_PORT}`,
    url: `${baseURL}/login`,
    reuseExistingServer: process.env.E2E_REUSE_SERVER === '1',
    timeout: 360_000,
    stdout: 'pipe',
    stderr: 'pipe',
    env: { ...buildAppEnv(), PORT: String(E2E_PORT) },
  },
});
