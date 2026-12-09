import { defineConfig, devices } from '@playwright/test';

/**
 * Static-harness e2e config: no Next webServer (port 3000) dependency.
 * Used by `pnpm test:e2e:streaming-perf`.
 */
export default defineConfig({
  // The pre-push gate retries a failed test once and reports it as flaky.
  retries: process.env.DAOYUAN_BROWSER_RETRIES === '1' ? 1 : 0,
  testDir: '.',
  testMatch: 'perf-harness.spec.ts',
  outputDir: '/tmp/daoyuan-playwright-streaming-perf-results',
  timeout: 180_000,
  expect: {
    timeout: 30_000,
  },
  fullyParallel: false,
  use: {
    trace: 'retain-on-failure',
  },
  projects: [
    {
      name: 'chromium-mobile',
      use: {
        ...devices['Pixel 5'],
        viewport: { width: 390, height: 844 },
      },
    },
  ],
});
