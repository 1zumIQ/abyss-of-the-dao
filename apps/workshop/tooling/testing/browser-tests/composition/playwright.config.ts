import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  // The pre-push gate retries a failed test once and reports it as flaky.
  retries: process.env.DAOYUAN_BROWSER_RETRIES === '1' ? 1 : 0,
  // Spec files build their static fixtures through one compiler for the run.
  globalSetup: '@daoyuan/config/testing/browser-fixture',
  testDir: '.',
  testMatch: '**/*.spec.ts',
  outputDir: '/tmp/daoyuan-workshop-composition-playwright-results',
  timeout: 30_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  reporter: 'line',
  use: { ...devices['Desktop Chrome'], trace: 'retain-on-failure' },
  projects: [{ name: 'chromium' }],
});
