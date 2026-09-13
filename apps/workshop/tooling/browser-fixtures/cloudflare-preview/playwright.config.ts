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
  CLOUDFLARE_PREVIEW_FIXTURE_DIRECTORY_VARIABLE,
  CLOUDFLARE_PREVIEW_FIXTURE_PATH_VARIABLE,
  CLOUDFLARE_PREVIEW_ORIGIN,
} from './fixture-contract';

const workshopRoot = fileURLToPath(new URL('../../..', import.meta.url));
let fixturePath = process.env[CLOUDFLARE_PREVIEW_FIXTURE_PATH_VARIABLE];
if (!fixturePath) {
  const fixtureDirectory = await mkdtemp(join(
    tmpdir(),
    'daoyuan-workshop-cloudflare-preview-',
  ));
  fixturePath = join(fixtureDirectory, 'registry-fixture.json');
  const fixture = await createSignedPublicRouteRegistryFixture();
  await writeFile(
    fixturePath,
    encodePublicRouteRegistryFixture(fixture),
    { encoding: 'utf8', mode: 0o600 },
  );
  process.env[CLOUDFLARE_PREVIEW_FIXTURE_DIRECTORY_VARIABLE] = fixtureDirectory;
  process.env[CLOUDFLARE_PREVIEW_FIXTURE_PATH_VARIABLE] = fixturePath;
}

export default defineConfig({
  expect: {
    timeout: 10_000,
  },
  fullyParallel: false,
  globalTeardown: './teardown.ts',
  outputDir: '/tmp/daoyuan-workshop-cloudflare-preview-playwright-results',
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        baseURL: CLOUDFLARE_PREVIEW_ORIGIN,
        // Headless Chromium hides native scrollbars by default, masking layout shifts.
        launchOptions: { ignoreDefaultArgs: ['--hide-scrollbars'] },
      },
    },
  ],
  reporter: 'line',
  testDir: '.',
  testMatch: 'preview-worker.spec.ts',
  timeout: 30_000,
  use: {
    trace: 'retain-on-failure',
  },
  webServer: {
    command:
      'pnpm exec tsx tooling/browser-fixtures/cloudflare-preview/run-preview.ts',
    cwd: workshopRoot,
    env: {
      ...process.env,
      [CLOUDFLARE_PREVIEW_FIXTURE_PATH_VARIABLE]: fixturePath,
    },
    reuseExistingServer: false,
    timeout: 180_000,
    url: `${CLOUDFLARE_PREVIEW_ORIGIN}/workshop/configurations`,
  },
});
