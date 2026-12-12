import { defineConfig, devices } from '@playwright/test';
import { fixtureDefaults } from '@daoyuan/config/testing/playwright';

export default defineConfig({
  ...fixtureDefaults,
  testDir: '.', testMatch: '*.spec.ts', fullyParallel: false, reporter: 'line',
  outputDir: '/tmp/daoyuan-notifications-playwright-results',
  expect: { timeout: 10_000 },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  use: { trace: 'retain-on-failure' }, timeout: 30_000,
});
