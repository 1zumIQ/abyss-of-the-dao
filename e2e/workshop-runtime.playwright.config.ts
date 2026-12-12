import { availableParallelism } from 'node:os';
import { defineConfig, devices } from '@playwright/test';
import { retries } from '@daoyuan/config/testing/playwright';

/** Built Scripts bundles and a local Tavern boundary; no zone server or CDN. */
export default defineConfig({
  retries,
  testDir: './cross-zone',
  testMatch: [
    'workshop-runtime-upgrade.acceptance.ts',
    'workshop-tavern-viewport.acceptance.ts',
    'workshop-tavern-connection.acceptance.ts',
  ],
  outputDir: '/tmp/daoyuan-playwright-workshop-runtime-results',
  timeout: 30_000,
  expect: { timeout: 5_000 },
  // Cases share a fixture server per file. At most three files run in each of two browsers.
  fullyParallel: false,
  workers: Math.min(6, availableParallelism()),
  use: { trace: 'retain-on-failure' },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'webkit', use: { ...devices['iPhone 13'] } },
  ],
});
