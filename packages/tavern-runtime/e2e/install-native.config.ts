import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: '.', testMatch: ['install-native.spec.ts', 'install-scripts.spec.ts', 'native-write-order.spec.ts'], fullyParallel: false, workers: 1,
  timeout: 240000, expect: { timeout: 30000 },
  outputDir: process.env.INSTALL_E2E_OUTPUT ?? `/tmp/daoyuan-creator-install-playwright-${Date.now()}`,
  reporter: 'list', use: { viewport: { width: 1440, height: 1000 }, actionTimeout: 15000, trace: 'retain-on-failure', screenshot: 'only-on-failure' },
});
