import { defineConfig } from '@playwright/test';
import { availableParallelism, tmpdir } from 'node:os';
import path from 'node:path';

export default defineConfig({
  testDir: '.',
  testMatch: 'http-crypto.spec.ts',
  fullyParallel: true,
  workers: Math.min(4, availableParallelism()),
  timeout: 60_000,
  expect: { timeout: 10_000 },
  outputDir: process.env.OPENING_HTTP_CRYPTO_OUTPUT
    ?? path.join(tmpdir(), `daoyuan-opening-http-crypto-${Date.now()}`),
  reporter: 'list',
  use: {
    browserName: 'chromium',
    viewport: { width: 1000, height: 900 },
    launchOptions: {
      // The insecure origin is a loopback alias that only this browser can resolve.
      args: ['--host-resolver-rules=MAP tavern-review.invalid 127.0.0.1', '--proxy-server=direct://'],
    },
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
});
