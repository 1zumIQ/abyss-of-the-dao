import { fileURLToPath } from 'node:url';

import { defineConfig, devices } from '@playwright/test';

const workshopRoot = fileURLToPath(new URL('../../..', import.meta.url));
const baseUse = {
  ...devices['Desktop Chrome'],
  baseURL: 'http://127.0.0.1:3001',
} as const;

export default defineConfig({
  expect: {
    timeout: 5_000,
  },
  fullyParallel: false,
  outputDir: '/tmp/daoyuan-workshop-public-production-playwright-results',
  projects: [
    {
      name: 'desktop-config',
      use: {
        ...baseUse,
        viewport: { width: 1_280, height: 800 },
      },
    },
    {
      name: 'mobile-320-config',
      use: {
        ...baseUse,
        viewport: { width: 320, height: 720 },
      },
    },
    {
      name: 'mobile-360-a11y-config',
      use: {
        ...baseUse,
        contextOptions: {
          forcedColors: 'active',
          reducedMotion: 'reduce',
        },
        viewport: { width: 360, height: 800 },
      },
    },
    {
      name: 'desktop-public-no-javascript',
      use: {
        ...baseUse,
        javaScriptEnabled: false,
        viewport: { width: 1_280, height: 800 },
      },
    },
    {
      name: 'mobile-360-public-no-javascript',
      use: {
        ...baseUse,
        javaScriptEnabled: false,
        viewport: { width: 360, height: 800 },
      },
    },
  ],
  reporter: 'line',
  testDir: '.',
  testMatch: 'public-production.spec.ts',
  timeout: 30_000,
  use: {
    trace: 'retain-on-failure',
  },
  webServer: {
    command:
      'pnpm exec tsx tooling/http/serve-public-route-production-fixture.ts --port=3001',
    cwd: workshopRoot,
    reuseExistingServer: false,
    timeout: 30_000,
    url: 'http://127.0.0.1:3001/workshop/configurations',
  },
});
