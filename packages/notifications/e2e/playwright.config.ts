import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: '.', testMatch: '*.spec.ts', fullyParallel: false, reporter: 'line',
  outputDir: '/tmp/daoyuan-notifications-playwright-results',
  expect: { timeout: 10_000 },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  use: { trace: 'retain-on-failure' }, timeout: 30_000,
});
