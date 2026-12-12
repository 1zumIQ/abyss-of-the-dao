import { defineConfig } from '@playwright/test';
import { retries } from '@daoyuan/config/testing/playwright';
import { tmpdir } from 'node:os';
import path from 'node:path';

export default defineConfig({
  retries,
  testDir: '.',
  testMatch: 'auth-return.spec.ts',
  fullyParallel: false,
  workers: 1,
  timeout: 180_000,
  expect: { timeout: 30_000 },
  outputDir: process.env.OPENING_E2E_OUTPUT
    ?? path.join(tmpdir(), `daoyuan-creator-delivery-playwright-${Date.now()}`),
  reporter: 'list',
  use: {
    viewport: { width: 1440, height: 1000 },
    actionTimeout: 15_000,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
});
