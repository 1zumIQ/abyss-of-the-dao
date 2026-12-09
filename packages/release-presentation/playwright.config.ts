import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  // The pre-push gate retries a failed test once and reports it as flaky.
  retries: process.env.DAOYUAN_BROWSER_RETRIES === '1' ? 1 : 0,
  testDir: './e2e',
  outputDir: '/tmp/daoyuan-release-presentation-playwright-results',
  timeout: 30_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  reporter: 'line',
  use: { trace: 'retain-on-failure' },
});
