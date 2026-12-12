import { defineConfig, devices } from '@playwright/test';

/** Absolute frame and long-task budgets, measured on an otherwise idle browser. */
const performanceBudget = /@performance-budget/u;

export default defineConfig({
  // Full CI retries functional failures once.
  retries: process.env.DAOYUAN_BROWSER_RETRIES === '1' ? 1 : 0,
  // Spec files build their static fixtures through one compiler for the run.
  globalSetup: '@daoyuan/config/testing/browser-fixture',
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
