import { readFile } from 'node:fs/promises';

import { expect, test, type Page } from '@playwright/test';

import {
  decodePublicRouteRegistryFixture,
} from '../../http/public-route-registry-fixture-file';
import {
  CLOUDFLARE_PREVIEW_FIXTURE_PATH_VARIABLE,
  CLOUDFLARE_PREVIEW_ORIGIN,
} from './fixture-contract';

function captureBrowserErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') {
      errors.push(`console: ${message.text()}`);
    }
  });
  page.on('pageerror', (error) => {
    errors.push(`pageerror: ${error.message}`);
  });
  return errors;
}

test('fresh Cloudflare dist bootstraps the Preview Worker', async ({ page }) => {
  const fixturePath = process.env[CLOUDFLARE_PREVIEW_FIXTURE_PATH_VARIABLE];
  if (!fixturePath) throw new Error('Cloudflare preview fixture is unavailable');
  const fixture = decodePublicRouteRegistryFixture(
    await readFile(fixturePath, 'utf8'),
  );
  const browserErrors = captureBrowserErrors(page);
  const workerUrls: string[] = [];
  page.on('worker', (worker) => workerUrls.push(worker.url()));

  await page.route(
    `${CLOUDFLARE_PREVIEW_ORIGIN}${fixture.currentPathname}`,
    (route) => route.fulfill({
      body: Buffer.from(fixture.descriptorBytes),
      headers: {
        'cache-control': 'no-store',
        'content-type': 'application/json',
        etag: '"cloudflare-preview-current"',
      },
      status: 200,
    }),
  );
  const indexUrl = new URL(
    fixture.indexPathname.slice(1),
    fixture.contentBaseUrl,
  ).toString();
  await page.route(indexUrl, (route) => route.fulfill({
    body: Buffer.from(fixture.indexBytes),
    headers: {
      'access-control-allow-origin': CLOUDFLARE_PREVIEW_ORIGIN,
      'cache-control': 'public, max-age=31536000, immutable',
      'content-type': 'application/json',
      etag: '"cloudflare-preview-index"',
    },
    status: 200,
  }));

  const response = await page.goto('/workshop/configurations');

  expect(response?.status()).toBe(200);
  await expect(page).toHaveTitle(/配置/u);
  await expect(
    page.getByRole('heading', { level: 1, name: '配置', exact: true }),
  ).toBeVisible();
  await expect(page.getByText('请选择角色卡', { exact: true }).first())
    .toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect.poll(async () => page.evaluate(() => {
    const scrollingElement = document.scrollingElement;
    return scrollingElement === null
      || scrollingElement.scrollHeight <= scrollingElement.clientHeight + 1;
  })).toBe(true);

  await expect.poll(() => workerUrls.length).toBeGreaterThan(0);
  const previewWorkerUrl = workerUrls.find((url) => (
    /\/workshop-preview\.worker-[A-Za-z0-9_-]+\.js$/u.test(
      new URL(url).pathname,
    )
  ));
  expect(previewWorkerUrl).toBeDefined();
  const workerUrl = new URL(previewWorkerUrl!);
  expect(workerUrl.protocol).toBe('http:');
  expect(workerUrl.origin).toBe(CLOUDFLARE_PREVIEW_ORIGIN);
  expect(workerUrl.search).toBe('');
  expect(workerUrl.hash).toBe('');
  await expect(page.getByRole('alert')).toHaveCount(0);
  expect(browserErrors).toEqual([]);
});
