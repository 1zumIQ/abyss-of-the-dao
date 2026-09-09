import { defineConfig, devices } from '@playwright/test';

// Fully routed fixture OAuth; real browser WebCrypto, IndexedDB and auth adapters.
export default defineConfig({
  testDir: './cross-zone',
  testMatch: 'applause-external-auth.spec.ts',
  grep: /consumer binds real browser DPoP/u,
  outputDir: '/tmp/daoyuan-dpop-browser-results',
  workers: 1,
  timeout: 30_000,
  use: {
    baseURL: 'https://dpop-fixture.test',
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'webkit', use: { ...devices['Desktop Safari'] } },
  ],
});
