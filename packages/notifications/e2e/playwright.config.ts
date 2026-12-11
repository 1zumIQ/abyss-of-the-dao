import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  // The pre-push gate retries a failed test once and reports it as flaky.
  retries: process.env.DAOYUAN_BROWSER_RETRIES === '1' ? 1 : 0,
  // Spec files build their static fixtures through one compiler for the run.
  globalSetup: '@daoyuan/config/testing/browser-fixture',
  testDir: '.', testMatch: '*.spec.ts', fullyParallel: false, reporter: 'line',
  outputDir: '/tmp/daoyuan-notifications-playwright-results',
  expect: { timeout: 10_000 },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  use: { trace: 'retain-on-failure' }, timeout: 30_000,
});
