import { defineConfig, devices } from '@playwright/test';

// External-host routed fixtures plus native cross-site OAuth; real WebCrypto and IndexedDB.
export default defineConfig({
  testDir: '..',
  testMatch: ['cross-zone/applause-external-auth.spec.ts', 'auth/embedded-consumer.acceptance.ts', 'auth/workshop-login.acceptance.ts', 'auth/workshop-preview.acceptance.ts'],
  grep: /consumer binds real browser DPoP|cross-site settings login|Workshop React shared login|Workshop protected preview/u,
  outputDir: '/tmp/daoyuan-dpop-browser-results',
  // Each file/project owns its fixtures; keep cases within a file sequential.
  fullyParallel: false,
  workers: 4,
  timeout: 30_000,
  use: {
    baseURL: 'https://dpop-fixture.test',
    ignoreHTTPSErrors: true,
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'webkit', use: { ...devices['Desktop Safari'] } },
    // Playwright's iPad device emulation is not physical iPadOS or TauriTavern evidence.
    { name: 'webkit-ipad', use: { ...devices['iPad (gen 7)'] }, testIgnore: 'cross-zone/**' },
  ],
});
