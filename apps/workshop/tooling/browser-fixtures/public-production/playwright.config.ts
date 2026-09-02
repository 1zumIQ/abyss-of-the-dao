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
import {
  PUBLIC_PRODUCTION_DEFAULT_PORT,
  PUBLIC_PRODUCTION_FIXTURE_DIRECTORY_VARIABLE,
  PUBLIC_PRODUCTION_FIXTURE_PATH_VARIABLE,
} from './fixture-contract';

const workshopRoot = fileURLToPath(new URL('../../..', import.meta.url));
const port = Number(
  process.env.DAOYUAN_WORKSHOP_PUBLIC_PRODUCTION_PORT
    ?? PUBLIC_PRODUCTION_DEFAULT_PORT,
);

if (!Number.isInteger(port) || port < 1 || port > 65_535) {
  throw new Error('DAOYUAN_WORKSHOP_PUBLIC_PRODUCTION_PORT must be a valid TCP port');
}

const baseURL = `http://127.0.0.1:${port}`;
const baseUse = {
  ...devices['Desktop Chrome'],
  baseURL,
} as const;
let fixturePath = process.env[PUBLIC_PRODUCTION_FIXTURE_PATH_VARIABLE];
if (!fixturePath) {
  const fixtureDirectory = await mkdtemp(join(
    tmpdir(),
    'daoyuan-workshop-public-production-',
  ));
  fixturePath = join(fixtureDirectory, 'registry-fixture.json');
  const fixture = await createSignedPublicRouteRegistryFixture({
    directoryPackageCount: 13,
  });
  await writeFile(
    fixturePath,
    encodePublicRouteRegistryFixture(fixture),
    { encoding: 'utf8', mode: 0o600 },
  );
  process.env[PUBLIC_PRODUCTION_FIXTURE_DIRECTORY_VARIABLE] = fixtureDirectory;
  process.env[PUBLIC_PRODUCTION_FIXTURE_PATH_VARIABLE] = fixturePath;
}

export default defineConfig({
  expect: {
    timeout: 5_000,
  },
  fullyParallel: false,
  globalTeardown: './teardown.ts',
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
      `pnpm exec tsx tooling/browser-fixtures/public-production/run-production.ts --port=${port}`,
    cwd: workshopRoot,
    env: {
      ...process.env,
      [PUBLIC_PRODUCTION_FIXTURE_PATH_VARIABLE]: fixturePath,
    },
    reuseExistingServer: false,
    timeout: 300_000,
    url: `${baseURL}/workshop/configurations`,
  },
});
