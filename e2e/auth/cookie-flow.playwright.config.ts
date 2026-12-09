import { defineConfig, devices } from '@playwright/test';

// The OAuth fixture owns its HTTPS server; no Wiki deployment or credentials are used.
// The .acceptance.ts suffix keeps this isolated suite out of the root app server run.
export default defineConfig({
  // The pre-push gate retries a failed test once and reports it as flaky.
  retries: process.env.DAOYUAN_BROWSER_RETRIES === '1' ? 1 : 0,
  testDir: '.',
  testMatch: 'cookie-flow.acceptance.ts',
  outputDir: '/tmp/daoyuan-auth-cookie-flow-results',
  workers: 2,
  timeout: 30_000,
  expect: { timeout: 8_000 },
  use: { ignoreHTTPSErrors: true, trace: 'retain-on-failure' },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'webkit', use: { ...devices['Desktop Safari'] } },
  ],
});
