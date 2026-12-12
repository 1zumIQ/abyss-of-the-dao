import { availableParallelism } from 'node:os';
import { defineConfig, devices } from '@playwright/test';

const HTTP_HOST_ACCEPTANCE = 'auth/http-host-consumer.acceptance.ts';

// External-host routed fixtures plus native cross-site OAuth; real WebCrypto and IndexedDB.
export default defineConfig({
  // Full CI retries a failed test once and reports it as flaky.
  retries: process.env.DAOYUAN_BROWSER_RETRIES === '1' ? 1 : 0,
  testDir: '..',
  testMatch: ['cross-zone/applause-external-auth.spec.ts', 'auth/embedded-consumer.acceptance.ts', 'auth/workshop-login.acceptance.ts', 'auth/workshop-preview.acceptance.ts', 'auth/http-host-consumer.acceptance.ts'],
  grep: /consumer binds real browser DPoP|cross-site settings login|Workshop React shared login|Workshop protected preview|nonsecure and secure parents/u,
  outputDir: '/tmp/daoyuan-dpop-browser-results',
  // Each file/project owns its fixtures; keep cases within a file sequential.
  fullyParallel: false,
  workers: Math.min(4, availableParallelism()),
  timeout: 30_000,
  use: {
    baseURL: 'https://dpop-fixture.test',
    ignoreHTTPSErrors: true,
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] }, testIgnore: HTTP_HOST_ACCEPTANCE },
    // Mapping a non-loopback name is what makes the frame beneath this parent nonsecure.
    {
      name: 'chromium-http-host',
      testMatch: HTTP_HOST_ACCEPTANCE,
      use: {
        ...devices['Desktop Chrome'],
        // A loopback alias, which a proxy from the environment cannot reach.
        launchOptions: { args: ['--host-resolver-rules=MAP tavern-http.invalid 127.0.0.1', '--proxy-server=direct://'] },
      },
    },
    { name: 'webkit', use: { ...devices['Desktop Safari'] }, testIgnore: HTTP_HOST_ACCEPTANCE },
    // Playwright's iPad device emulation is not physical iPadOS or TauriTavern evidence.
    { name: 'webkit-ipad', use: { ...devices['iPad (gen 7)'] }, testIgnore: ['cross-zone/**', HTTP_HOST_ACCEPTANCE] },
  ],
});
