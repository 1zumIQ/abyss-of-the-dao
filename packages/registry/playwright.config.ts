import { defineConfig, devices } from '@playwright/test';

/** Absolute frame and long-task budgets, measured on an otherwise idle browser. */
const performanceBudget = /@performance-budget/u;

export default defineConfig({
  // The pre-push gate retries a failed test once and reports it as flaky.
  retries: process.env.DAOYUAN_BROWSER_RETRIES === '1' ? 1 : 0,
  // Spec files build their static fixtures through one compiler for the run.
  globalSetup: '@daoyuan/config/testing/browser-fixture',
  testDir: './e2e',
  outputDir: '/tmp/daoyuan-registry-playwright-results',
  timeout: 30_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  projects: [
    { name: 'chromium', grepInvert: performanceBudget, use: { ...devices['Desktop Chrome'] } },
    {
      // Runs after the main project, one test at a time, so no other page
      // competes for the CPU these budgets measure.
      name: 'chromium-performance',
      grep: performanceBudget,
      dependencies: ['chromium'],
      workers: 1,
      use: { ...devices['Desktop Chrome'] },
    },
  ],
  reporter: 'line',
  use: { trace: 'retain-on-failure' },
});
