import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: '.',
  testMatch: ['frame-startup.spec.ts', 'refresh-read-cancellation.spec.ts', 'runner-lifecycle.spec.ts'],
  workers: 1,
  timeout: 20_000,
  outputDir: '../test-results/transport',
  reporter: 'list',
  use: { trace: 'retain-on-failure' },
  projects: [
    { name: 'chromium', use: { browserName: 'chromium' } },
    { name: 'webkit', use: { browserName: 'webkit' } },
  ],
});
