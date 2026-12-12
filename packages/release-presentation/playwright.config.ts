import { defineConfig, devices } from '@playwright/test';
import { fixtureDefaults } from '@daoyuan/config/testing/playwright';

export default defineConfig({
  ...fixtureDefaults,
  testDir: './e2e',
  outputDir: '/tmp/daoyuan-release-presentation-playwright-results',
  timeout: 30_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  reporter: 'line',
  use: { trace: 'retain-on-failure' },
});
