import { defineConfig, devices } from '@playwright/test';

/** Built Scripts bundles and a local Tavern boundary; no zone server or CDN. */
export default defineConfig({
  testDir: './cross-zone',
  testMatch: [
    'workshop-runtime-upgrade.acceptance.ts',
    'workshop-tavern-viewport.acceptance.ts',
    'workshop-tavern-connection.acceptance.ts',
  ],
  outputDir: '/tmp/daoyuan-playwright-workshop-runtime-results',
  timeout: 30_000,
  expect: { timeout: 5_000 },
  fullyParallel: false,
  workers: 1,
  use: { trace: 'retain-on-failure' },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'webkit', use: { ...devices['iPhone 13'] } },
  ],
});
