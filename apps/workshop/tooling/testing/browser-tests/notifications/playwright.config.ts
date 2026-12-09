import { defineConfig, devices } from '@playwright/test';

/** Uses the existing Wiki → Workshop development servers and Preview database. */
export default defineConfig({
  // The pre-push gate retries a failed test once and reports it as flaky.
  retries: process.env.DAOYUAN_BROWSER_RETRIES === '1' ? 1 : 0,
  testDir: '.',
  testMatch: 'notifications.spec.ts',
  outputDir: '/tmp/daoyuan-notifications-preview-results',
  fullyParallel: false,
  workers: 1,
  reporter: 'line',
  timeout: 120_000,
  expect: { timeout: 15_000 },
  use: {
    baseURL: 'http://127.0.0.1:3000',
    locale: 'en-US',
    actionTimeout: 15_000,
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
    { name: 'mobile', use: { ...devices['Pixel 7'] } },
  ],
});
