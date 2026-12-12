import { randomBytes } from 'node:crypto';
import { defineConfig, devices, type Project } from '@playwright/test';
import {
  CATALOG_ASSET_ORIGIN_READY_PATH,
  catalogAssetOrigin,
} from './e2e/fixtures/catalog-asset-origin-address';
import { onlySelectsStandaloneFixtures } from './e2e/fixtures/standalone-selection';

const builtWiki = process.env.DAOYUAN_E2E_BUILT_WIKI === 'true';
const ownServers = builtWiki || process.env.DAOYUAN_E2E_OWN_SERVERS === 'true';
const reuseExistingServer = !ownServers && !process.env.CI;
const externalBaseUrl = ownServers ? undefined : process.env.PLAYWRIGHT_BASE_URL;
const baseURL = externalBaseUrl ?? 'http://127.0.0.1:3000';
const wikiProvider = builtWiki ? 'cloudflare' : ownServers ? undefined : process.env.DAOYUAN_WIKI_PLATFORM_PROVIDER;
const localWorkshop = ownServers && !builtWiki && process.env.DAOYUAN_E2E_LOCAL_WORKSHOP === 'true';
// Measure the optimized browser bundle. Keep assets and Worker bindings local.
const builtWikiCommand = [
  'pnpm --filter @daoyuan/wiki seed:wiki-datasets &&',
  'pnpm --filter @daoyuan/wiki exec wrangler dev --config dist/server/wrangler.json',
  '--local --persist-to .wrangler/state --ip 127.0.0.1 --port 3000 --env-file /dev/null',
  '--var DAOYUAN_ENVIRONMENT:development',
  `--var DAOYUAN_ASSET_ORIGIN:${catalogAssetOrigin}`,
  '--var NEXT_PUBLIC_SITE_URL:http://127.0.0.1:3000 --var DAOYUAN_AUTH_ORIGIN:http://127.0.0.1:3000',
].join(' ');
// By default every zone, from the development launcher `pnpm dev` runs. The
// suite starts it directly, so its Turbo task keys on the zones and the
// launcher, not on the operations CLI around it.
const webServerCommand = wikiProvider === 'cloudflare'
  ? (builtWiki ? builtWikiCommand : 'pnpm --filter @daoyuan/wiki dev:cloudflare')
  : 'node --import tsx tooling/dev/run-development.ts'
    + (localWorkshop ? ' --zone=wiki --zone=scripts --zone=check-ip --zone=notifications' : '');

/**
 * Suites whose evidence the development servers cannot give. Each runs only in
 * its own project, which exists only when its environment is declared; the
 * default project never selects them, so none of them can skip silently.
 */
const environmentSuites = [
  {
    project: 'production-artifact',
    tag: '@production-artifact',
    enabled: process.env.DAOYUAN_PREFETCH_BUDGET_E2E === 'true',
    requires: 'DAOYUAN_PREFETCH_BUDGET_E2E=true and PLAYWRIGHT_BASE_URL at a fresh production artifact',
  },
  {
    project: 'built-cache',
    tag: '@built-cache',
    enabled: externalBaseUrl !== undefined,
    requires: "PLAYWRIGHT_BASE_URL at the built, seeded Worker (Wiki's run-built-cache-acceptance)",
  },
  {
    project: 'applause-board',
    tag: '@applause-board',
    enabled: process.env.DAOYUAN_E2E_APPLAUSE_BOARD === 'true',
    requires: 'DAOYUAN_E2E_APPLAUSE_BOARD=true and a Wiki whose latest weekly board lists characters',
  },
] as const;

if (process.env.DAOYUAN_PREFETCH_BUDGET_E2E === 'true' && !externalBaseUrl) {
  throw new Error('DAOYUAN_PREFETCH_BUDGET_E2E needs PLAYWRIGHT_BASE_URL: a development server is not production evidence.');
}
if (!process.env.TEST_WORKER_INDEX) {
  for (const suite of environmentSuites.filter(({ enabled }) => !enabled)) {
    console.log(`[playwright] ${suite.tag} tests are not selected; they need ${suite.requires}.`);
  }
}

const mobile = {
  ...devices['Pixel 5'],
  viewport: { width: 390, height: 844 },
};
const startsServers = !externalBaseUrl
  && !onlySelectsStandaloneFixtures(process.argv.slice(2), `${import.meta.dirname}/e2e`);
const environmentTags = new RegExp(environmentSuites.map(({ tag }) => tag).join('|'), 'u');
/** Absolute frame and long-task budgets, measured on an otherwise idle browser. */
const performanceBudget = /@performance-budget/u;

export default defineConfig({
  // Full CI retries a failed test once and reports it as flaky.
  retries: process.env.DAOYUAN_BROWSER_RETRIES === '1' ? 1 : 0,
  testDir: './e2e',
  testIgnore: [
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
  globalSetup: [
    // Specs build their static fixtures through one compiler for the run.
    './packages/config/testing/browser-fixture.ts',
    // The zones report ready before compiling the routes the specs open.
    ...(startsServers && !wikiProvider ? ['./e2e/fixtures/prewarm-development-routes.ts'] : []),
  ],
  webServer: !startsServers
    ? undefined
    : [
        ...(localWorkshop ? [{
          command: 'pnpm --filter @daoyuan/workshop exec tsx tooling/testing/browser-fixtures/cloudflare-preview/run-preview.ts --wiki',
          wait: { stdout: /Wiki registry index (?<wiki_index_url>https:\/\/\S+) (?<wiki_index_path>[^\r\n]+)\r?\n/u },
          timeout: 300_000,
        }] : []),
        {
          // Catalog images come from this fixture, never the production CDN,
          // so no test waits on the network. Starts before the Wiki projects
          // its images through it.
          command: 'pnpm exec tsx e2e/fixtures/catalog-asset-origin.ts',
          url: `${catalogAssetOrigin}${CATALOG_ASSET_ORIGIN_READY_PATH}`,
          reuseExistingServer,
          timeout: 60_000,
        },
        {
          // Projects catalog images through the origin above. A server started
          // outside Playwright keeps its own asset origin.
          command: webServerCommand,
          env: {
            DAOYUAN_ASSET_ORIGIN: catalogAssetOrigin,
            // The real anonymous session and cookie-probe routes require a
            // 32-byte key. Generate one just for this isolated test server.
            ...(localWorkshop ? { DAOYUAN_AUTH_SESSION_SECRET: randomBytes(32).toString('base64') } : {}),
          },
          url: 'http://127.0.0.1:3000/v51',
          reuseExistingServer,
          // A cold CI start includes catalog seeding and Vite compilation.
          // This bounds server readiness only, before any test or timing sample.
          timeout: process.env.CI ? 300_000 : 120_000,
          // Let the dev launcher forward shutdown to Turbo's zone processes.
          gracefulShutdown: { signal: 'SIGTERM', timeout: 10_000 },
        },
        // The launcher starts every zone, but the Wiki answers first; specs
        // that open Workshop or Scripts pages would race their startup. These
        // entries only wait for each zone behind the Wiki's proxy.
        ...(wikiProvider ? [] : ['http://127.0.0.1:3000/workshop', 'http://127.0.0.1:3000/scripts/fixture.html']).map((url) => ({
          command: 'node -e "setInterval(() => {}, 1 << 30)"',
          url,
          reuseExistingServer: true,
          timeout: 180_000,
        })),
      ],
  projects: [
    {
      name: 'chromium-mobile',
      grepInvert: [environmentTags, performanceBudget],
      use: mobile,
    },
    {
      // Runs after the main project, one test at a time, so no other page
      // competes for the CPU these budgets measure.
      name: 'chromium-mobile-performance',
      grep: performanceBudget,
      grepInvert: environmentTags,
      dependencies: ['chromium-mobile'],
      workers: 1,
      use: mobile,
    },
    ...environmentSuites.filter(({ enabled }) => enabled).map((suite): Project => ({
      name: suite.project,
      grep: new RegExp(suite.tag, 'u'),
      use: mobile,
    })),
  ],
});
