import { defineConfig, devices } from '@playwright/test';
import { fixtureDefaults } from '@daoyuan/config/testing/playwright';

export default defineConfig({
  ...fixtureDefaults,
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
