import { defineConfig } from '@playwright/test';
import { tmpdir } from 'node:os';
import path from 'node:path';

const input = process.env.OPENING_CREATOR_VISUAL_URL;
if (!input) throw new Error('Set OPENING_CREATOR_VISUAL_URL to the compiled local creator/debug.html.');
const url = new URL(input);
if (!['http:', 'https:'].includes(url.protocol)
  || !['localhost', '127.0.0.1'].includes(url.hostname)
  || url.username || url.password || !url.pathname.endsWith('/debug.html')) {
  throw new Error('Opening creator visual checks require localhost/127.0.0.1 and the read-only debug.html document.');
}

const outputDir = path.resolve(process.env.OPENING_CREATOR_VISUAL_OUTPUT
  ?? path.join(tmpdir(), `daoyuan-opening-visual-${Date.now()}`));

export default defineConfig({
  testDir: '.',
  testMatch: 'visual.spec.ts',
  fullyParallel: false,
  workers: 1,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  outputDir,
  reporter: 'list',
  use: {
    baseURL: url.href,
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
