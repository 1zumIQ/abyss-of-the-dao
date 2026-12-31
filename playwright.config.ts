import { randomBytes } from 'node:crypto';
import { defineConfig, devices, type Project } from '@playwright/test';
import { developmentZones } from './packages/config/development-ports';
import { retries, trace } from './packages/config/testing/playwright';
import {
  CATALOG_ASSET_ORIGIN_READY_PATH,
  catalogAssetOrigin,
} from './e2e/fixtures/catalog-asset-origin-address';
import { onlySelectsStandaloneFixtures } from './e2e/fixtures/standalone-selection';
import { wikiOrigin, wikiPort } from './e2e/fixtures/wiki-origin';
import { selectedWikiSuite, type DevelopmentZone } from './e2e/fixtures/wiki-suites';

const builtWiki = process.env.DAOYUAN_E2E_BUILT_WIKI === 'true';
const ownServers = builtWiki || process.env.DAOYUAN_E2E_OWN_SERVERS === 'true';
const reuseExistingServer = !ownServers && !process.env.CI;
const externalBaseUrl = ownServers ? undefined : process.env.PLAYWRIGHT_BASE_URL;
const baseURL = externalBaseUrl ?? wikiOrigin;
const wikiProvider = builtWiki ? 'cloudflare' : ownServers ? undefined : process.env.DAOYUAN_WIKI_PLATFORM_PROVIDER;
// One Wiki suite runs only its specs and starts only the zones they open.
// Without one, every spec runs against every zone.
const suite = builtWiki ? undefined : selectedWikiSuite(process.env.DAOYUAN_E2E_SUITE);
const zones: readonly DevelopmentZone[] = suite?.zones ?? developmentZones;
// CI isolates the suites from external services: a generated session key and,
// for Workshop, the signed local Worker instead of the development zone.
const isolated = ownServers && !builtWiki && process.env.DAOYUAN_E2E_LOCAL_WORKSHOP === 'true';
const localWorkshop = isolated && zones.includes('workshop');
// Measure the optimized browser bundle. Keep assets and Worker bindings local.
const builtWikiCommand = [
  'pnpm --filter @daoyuan/wiki seed:wiki-datasets &&',
  'pnpm --filter @daoyuan/wiki exec wrangler dev --config dist/server/wrangler.json',
  `--local --persist-to .wrangler/state --ip 127.0.0.1 --port ${wikiPort} --env-file /dev/null`,
  '--var DAOYUAN_ENVIRONMENT:development',
  `--var DAOYUAN_ASSET_ORIGIN:${catalogAssetOrigin}`,
  `--var NEXT_PUBLIC_SITE_URL:${wikiOrigin} --var DAOYUAN_AUTH_ORIGIN:${wikiOrigin}`,
].join(' ');
// The development launcher `pnpm dev` runs, with only the selected zones.
// The suite starts it directly, so its Turbo task keys on those zones and
// the launcher, not on the operations CLI around it.
const launchedZones = zones.filter((zone) => !(localWorkshop && zone === 'workshop'));
const webServerCommand = wikiProvider === 'cloudflare'
  ? (builtWiki ? builtWikiCommand : 'pnpm --filter @daoyuan/wiki dev:cloudflare')
  : 'node --import tsx tooling/dev/run-development.ts'
    + (suite || localWorkshop ? launchedZones.map((zone) => ` --zone=${zone}`).join('') : '');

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
  {
    // Without a graphics card the world map keeps still, and hosted runners have none.
    project: 'graphics-card',
    tag: '@graphics-card',
    enabled: process.env.DAOYUAN_E2E_GRAPHICS_CARD === 'true',
    requires: 'DAOYUAN_E2E_GRAPHICS_CARD=true on a machine with a graphics card',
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
  && zones.length > 0
  && !onlySelectsStandaloneFixtures(process.argv.slice(2), `${import.meta.dirname}/e2e`);
const environmentTags = new RegExp(environmentSuites.map(({ tag }) => tag).join('|'), 'u');
/** Absolute frame and long-task budgets, measured on an otherwise idle browser. */
const performanceBudget = /@performance-budget/u;

export default defineConfig({
  // Playwright fetches the PR base at depth one for its report, making the
  // checkout shallow before the Wiki seed can trace catalog source commits.
  captureGitInfo: { diff: false },
  retries,
  testDir: './e2e',
  ...(suite ? { testMatch: suite.specs.map((spec) => new RegExp(`/e2e/${spec.replaceAll('.', '\\.')}$`, 'u')) } : {}),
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
    // Taking a DOM snapshot for every action (including 1,023 Tab presses)
    // competes with the browser. Full CI records the diagnostic retry.
    trace,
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
            // The launcher computes the same port; Wiki's own dev:cloudflare reads it.
            DAOYUAN_WIKI_PORT: String(wikiPort),
            // The real anonymous session and cookie-probe routes require a
            // 32-byte key. Generate one just for this isolated test server.
            ...(isolated ? { DAOYUAN_AUTH_SESSION_SECRET: randomBytes(32).toString('base64') } : {}),
          },
          url: `${wikiOrigin}/v51`,
          reuseExistingServer,
          // A cold CI start includes catalog seeding and Vite compilation.
          // This bounds server readiness only, before any test or timing sample.
          timeout: process.env.CI ? 300_000 : 120_000,
          // Let the dev launcher forward shutdown to Turbo's zone processes.
          gracefulShutdown: { signal: 'SIGTERM', timeout: 10_000 },
        },
        // The Wiki answers first; specs that open Workshop or Scripts pages
        // would race their startup. These entries only wait for each started
        // zone behind the Wiki's proxy.
        ...(wikiProvider ? [] : [
          ...(zones.includes('workshop') ? [`${wikiOrigin}/workshop`] : []),
          ...(zones.includes('scripts') ? [`${wikiOrigin}/scripts/fixture.html`] : []),
        ]).map((url) => ({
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
