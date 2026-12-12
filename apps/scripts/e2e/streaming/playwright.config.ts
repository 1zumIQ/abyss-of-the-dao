import { defineConfig, devices } from '@playwright/test';
import { retries } from '@daoyuan/config/testing/playwright';

/**
 * Static-harness e2e config: no Next webServer (port 3000) dependency.
 * Used by `pnpm test:e2e:streaming-perf`.
 */
export default defineConfig({
  retries,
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
