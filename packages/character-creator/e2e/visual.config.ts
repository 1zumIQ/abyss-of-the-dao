import { defineConfig } from '@playwright/test';
import { availableParallelism, tmpdir } from 'node:os';
import path from 'node:path';

const input = process.env.OPENING_CREATOR_VISUAL_URL;

const outputDir = path.resolve(process.env.OPENING_CREATOR_VISUAL_OUTPUT
  ?? path.join(tmpdir(), `daoyuan-opening-visual-${Date.now()}`));

export default defineConfig({
  testDir: '.',
  testMatch: 'visual.spec.ts',
  fullyParallel: false,
  workers: Math.min(4, availableParallelism()),
  timeout: 60_000,
  expect: { timeout: 10_000 },
  outputDir,
  reporter: 'list',
  use: {
    ...(input ? { baseURL: input } : {}),
    browserName: 'chromium',
    deviceScaleFactor: 1,
    actionTimeout: 10_000,
    navigationTimeout: 20_000,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'message-280', use: { viewport: { width: 280, height: 800 } } },
    { name: 'mobile-360', use: { viewport: { width: 360, height: 800 } } },
    { name: 'mobile-390', use: { viewport: { width: 390, height: 844 } } },
    { name: 'tablet-768', use: { viewport: { width: 768, height: 1024 } } },
    { name: 'desktop-1440', use: { viewport: { width: 1440, height: 1000 } } },
  ],
});
