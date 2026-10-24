import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  expect: {
    timeout: 5_000,
  },
  fullyParallel: false,
  outputDir: '/tmp/daoyuan-workshop-navigation-playwright-results',
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
  reporter: 'line',
  testDir: '.',
  testMatch: ['navigation.spec.ts', 'preview-panel.spec.ts', 'interaction-motion.spec.ts'],
  timeout: 20_000,
  use: {
    trace: 'retain-on-failure',
  },
});
