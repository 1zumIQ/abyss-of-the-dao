import { defineConfig, devices } from '@playwright/test';
import { fixtureDefaults } from '@daoyuan/config/testing/playwright';

/** Absolute frame and long-task budgets, measured on an otherwise idle browser. */
const performanceBudget = /@performance-budget/u;

export default defineConfig({
  ...fixtureDefaults,
  testDir: './e2e',
  outputDir: '/tmp/daoyuan-registry-playwright-results',
  timeout: 30_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  projects: process.env.DAOYUAN_BENCHMARK === 'true' ? [
    {
      name: 'chromium-performance',
      grep: performanceBudget,
      retries: 0,
      workers: 1,
      use: { ...devices['Desktop Chrome'], trace: 'off' },
    },
  ] : [
    { name: 'chromium', grepInvert: performanceBudget, use: { ...devices['Desktop Chrome'] } },
  ],
  reporter: 'line',
  use: { trace: 'retain-on-failure' },
});
