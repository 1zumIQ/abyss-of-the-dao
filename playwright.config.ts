import { defineConfig, devices } from '@playwright/test';
import { onlySelectsStandaloneFixtures } from './e2e/fixtures/standalone-selection';

const externalBaseUrl = process.env.PLAYWRIGHT_BASE_URL;
const baseURL = externalBaseUrl ?? 'http://127.0.0.1:3000';
const wikiProvider = process.env.DAOYUAN_WIKI_PLATFORM_PROVIDER;
const standaloneSelection = onlySelectsStandaloneFixtures(process.argv.slice(2), `${import.meta.dirname}/e2e`);
const webServerCommand = wikiProvider === 'cloudflare'
  ? 'pnpm --filter @daoyuan/wiki dev:cloudflare'
  : wikiProvider === 'vercel'
    ? 'pnpm --filter @daoyuan/wiki dev:vercel:preview'
    : 'pnpm dev';

export default defineConfig({
  testDir: './e2e',
  // Streaming-perf harness uses its own static server via apps/scripts/e2e/streaming/playwright.config.ts
  testIgnore: [
    '**/streaming/perf-harness.spec.ts',
    ...(wikiProvider ? [] : ['**/auth/wiki-runtime.spec.ts']),
  ],
  outputDir: '/tmp/daoyuan-playwright-results',
  timeout: 30_000,
  expect: {
    timeout: 10_000,
  },
  fullyParallel: false,
  use: {
    baseURL,
    trace: 'retain-on-failure',
  },
  webServer: externalBaseUrl || standaloneSelection
    ? undefined
    : {
        command: webServerCommand,
        url: 'http://127.0.0.1:3000/v51',
        reuseExistingServer: !process.env.CI,
        timeout: 120_000,
        // Let the dev launcher forward shutdown to Turbo's zone processes.
        gracefulShutdown: { signal: 'SIGTERM', timeout: 10_000 },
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
