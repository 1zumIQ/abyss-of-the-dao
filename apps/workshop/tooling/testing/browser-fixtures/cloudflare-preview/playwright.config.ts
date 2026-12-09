import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { defineConfig, devices } from '@playwright/test';

import {
  createSignedPublicRouteRegistryFixture,
} from '../../http/public-route-registry-fixture';
import {
  encodePublicRouteRegistryFixture,
} from '../../http/public-route-registry-fixture-file';
import { PUBLIC_PRODUCTION_FIXTURE_PATH_VARIABLE } from '../public-production/fixture-contract';
import {
  CLOUDFLARE_PREVIEW_FIXTURE_DIRECTORY_VARIABLE,
  CLOUDFLARE_PREVIEW_FIXTURE_PATH_VARIABLE,
  CLOUDFLARE_PREVIEW_ORIGIN,
} from './fixture-contract';

const workshopRoot = fileURLToPath(new URL('../../../..', import.meta.url));
let fixturePath = process.env[CLOUDFLARE_PREVIEW_FIXTURE_PATH_VARIABLE];
if (!fixturePath) {
  const fixtureDirectory = await mkdtemp(join(
    tmpdir(),
    'daoyuan-workshop-cloudflare-preview-',
  ));
  fixturePath = join(fixtureDirectory, 'registry-fixture.json');
  const fixture = await createSignedPublicRouteRegistryFixture({ directoryPackageCount: 13 });
  await writeFile(
    fixturePath,
    encodePublicRouteRegistryFixture(fixture),
    { encoding: 'utf8', mode: 0o600 },
  );
  process.env[CLOUDFLARE_PREVIEW_FIXTURE_DIRECTORY_VARIABLE] = fixtureDirectory;
  process.env[CLOUDFLARE_PREVIEW_FIXTURE_PATH_VARIABLE] = fixturePath;
}

process.env[PUBLIC_PRODUCTION_FIXTURE_PATH_VARIABLE] = fixturePath;

const publicUse = { ...devices['Desktop Chrome'], baseURL: CLOUDFLARE_PREVIEW_ORIGIN };

export default defineConfig({
  // The pre-push gate retries a failed test once and reports it as flaky.
  retries: process.env.DAOYUAN_BROWSER_RETRIES === '1' ? 1 : 0,
  expect: {
    timeout: 10_000,
  },
  fullyParallel: false,
  globalTeardown: './teardown.ts',
  outputDir: '/tmp/daoyuan-workshop-cloudflare-preview-playwright-results',
  projects: [
    {
      name: 'chromium',
      testMatch: [
        '**/cloudflare-preview/preview-worker.spec.ts',
        '**/cloudflare-preview/tavern-startup.spec.ts',
      ],
      use: {
        ...devices['Desktop Chrome'],
        baseURL: CLOUDFLARE_PREVIEW_ORIGIN,
        // Headless Chromium hides native scrollbars by default, masking layout shifts.
        launchOptions: { ignoreDefaultArgs: ['--hide-scrollbars'] },
      },
    },
    {
      // WebKit drops a cloned Error's cause; its Worker replies must not.
      name: 'webkit-preview-worker-replies',
      testMatch: '**/cloudflare-preview/preview-worker.spec.ts',
      grep: /Preview Worker replies keep their exception chain/u,
      use: { ...devices['Desktop Safari'], baseURL: CLOUDFLARE_PREVIEW_ORIGIN },
    },
    {
      name: 'mobile-webkit-directory',
      testMatch: '**/public-production/public-production.spec.ts',
      grep: /the mobile directory keeps variable-height cards separated while scrolling/u,
      use: { ...devices['iPhone 13'], baseURL: CLOUDFLARE_PREVIEW_ORIGIN },
    },
    ...[
      { name: 'desktop-config', viewport: { width: 1_280, height: 800 } },
      { name: 'mobile-320-config', viewport: { width: 320, height: 720 } },
      { name: 'mobile-360-a11y-config', viewport: { width: 360, height: 800 },
        contextOptions: { forcedColors: 'active' as const, reducedMotion: 'reduce' as const } },
      { name: 'desktop-public-no-javascript', javaScriptEnabled: false,
        viewport: { width: 1_280, height: 800 } },
      { name: 'mobile-360-public-no-javascript', javaScriptEnabled: false,
        viewport: { width: 360, height: 800 } },
    ].map(({ name, ...use }) => ({
      name,
      testMatch: '**/public-production/public-production.spec.ts',
      use: { ...publicUse, ...use },
    })),
  ],
  reporter: 'line',
  testDir: '..',
  timeout: 30_000,
  use: {
    trace: 'retain-on-failure',
  },
  webServer: {
    command:
      'pnpm exec tsx tooling/testing/browser-fixtures/cloudflare-preview/run-preview.ts',
    cwd: workshopRoot,
    env: {
      ...process.env,
      [CLOUDFLARE_PREVIEW_FIXTURE_PATH_VARIABLE]: fixturePath,
    },
    reuseExistingServer: false,
    timeout: 300_000,
    wait: { stdout: /Cloudflare public HTTP semantics verified/u },
  },
});
