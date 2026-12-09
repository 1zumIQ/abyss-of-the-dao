import { defineConfig, devices } from '@playwright/test';

/** Built Scripts bundles and a local Tavern boundary; no zone server or CDN. */
export default defineConfig({
  // The pre-push gate retries a failed test once and reports it as flaky.
  retries: process.env.DAOYUAN_BROWSER_RETRIES === '1' ? 1 : 0,
  testDir: './cross-zone',
  testMatch: [
    'workshop-runtime-upgrade.acceptance.ts',
    'workshop-tavern-viewport.acceptance.ts',
    'workshop-tavern-connection.acceptance.ts',
  ],
  outputDir: '/tmp/daoyuan-playwright-workshop-runtime-results',
  timeout: 30_000,
  expect: { timeout: 5_000 },
  // Tests within a file share its fixture server; each file and project gets its own worker.
  fullyParallel: false,
  workers: 6,
  use: { trace: 'retain-on-failure' },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'webkit', use: { ...devices['iPhone 13'] } },
  ],
});
