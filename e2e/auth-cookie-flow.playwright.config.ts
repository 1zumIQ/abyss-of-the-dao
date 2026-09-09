import { defineConfig, devices } from '@playwright/test';

// The OAuth fixture owns its HTTPS server; no Wiki deployment or credentials are used.
// The .acceptance.ts suffix keeps this isolated suite out of the root app server run.
export default defineConfig({
  testDir: '.',
  testMatch: 'auth-cookie-flow.acceptance.ts',
  outputDir: '/tmp/daoyuan-auth-cookie-flow-results',
  workers: 1,
  timeout: 30_000,
  expect: { timeout: 8_000 },
  use: { ignoreHTTPSErrors: true, trace: 'retain-on-failure' },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'webkit', use: { ...devices['Desktop Safari'] } },
  ],
});
