import { defineConfig, devices } from '@playwright/test';
import { retries, trace } from '@daoyuan/config/testing/playwright';

export default defineConfig({
  retries,
  testDir: './e2e',
  outputDir: '/tmp/daoyuan-world-map-playwright-results',
  // Every test serves the workspace with Vite, and all of them share its cache.
  workers: 1,
  use: { trace },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'webkit', use: { ...devices['iPhone 15'] } },
  ],
  reporter: 'line',
});
