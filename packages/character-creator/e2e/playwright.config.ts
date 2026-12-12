import { defineConfig } from '@playwright/test';
import { retries } from '@daoyuan/config/testing/playwright';
process.env.OPENING_E2E_OUTPUT ??= `/tmp/daoyuan-opening-tavern-playwright-${Date.now()}`;
export default defineConfig({
  retries,
  testDir: '.', testMatch: 'opening.spec.ts', fullyParallel: false, workers: 1,
  timeout: 180000, expect: { timeout: 30000 },
  outputDir: process.env.OPENING_E2E_OUTPUT,
  reporter: 'list', use: { viewport: { width: 1440, height: 1000 }, actionTimeout: 15000, trace: 'retain-on-failure', screenshot: 'only-on-failure' },
});
