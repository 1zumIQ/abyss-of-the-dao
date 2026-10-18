import { readFile, readdir } from 'node:fs/promises';

import { expect, test, type Page } from '@playwright/test';
import type { ElkNode } from 'elkjs';

import {
  decodePublicRouteRegistryFixture,
} from '../../http/public-route-registry-fixture-file';
import {
  CLOUDFLARE_PREVIEW_FIXTURE_PATH_VARIABLE,
  CLOUDFLARE_PREVIEW_ORIGIN,
} from './fixture-contract';


function captureBrowserErrors(
  page: Page,
  expectedResponseFailurePathnames: readonly string[] = [],
): string[] {
  const errors: string[] = [];
  const expectedPathnames = new Set([
    '/api/auth/session',
    ...expectedResponseFailurePathnames,
  ]);
  page.on('console', (message) => {
    const locationUrl = message.location().url;
    const expectedResponseFailure = message.type() === 'error'
      && message.text().startsWith('Failed to load resource:')
      && locationUrl.startsWith(CLOUDFLARE_PREVIEW_ORIGIN)
      && expectedPathnames.has(new URL(locationUrl).pathname);
    if (message.type() === 'error' && !expectedResponseFailure) {
      errors.push(`console: ${message.text()}`);
    }
  });
  page.on('pageerror', (error) => {
    errors.push(`pageerror: ${error.message}`);
  });
  return errors;
}

async function routeMissingPrimarySession(page: Page): Promise<void> {
  await page.route(
    `${CLOUDFLARE_PREVIEW_ORIGIN}/api/auth/session`,
    (route) => route.fulfill({
      body: '',
      headers: { 'cache-control': 'no-store' },
      status: 404,
    }),
  );
}

test('fresh Cloudflare dist lays out dependency geometry in the emitted ELK Worker', async ({ page }) => {
  const assets = await readdir(new URL('../../../dist/client/', import.meta.url), { recursive: true });
  const workerAsset = assets.find((name) => /(?:^|\/)elk-worker\.min[.-][A-Za-z0-9_-]+\.js$/u.test(name));
  expect(workerAsset).toBeDefined();
  await routeMissingPrimarySession(page);
  await page.goto('/workshop/configurations');

  const positions = await page.evaluate(async (url) => {
    const worker = new window.Worker(url);
    let requestId = 0;
    const send = <Result,>(request: Record<string, unknown>) => new Promise<Result>((resolve, reject) => {
      const id = ++requestId;
      worker.onerror = (event) => reject(new Error(event.message));
      worker.onmessage = (event: MessageEvent<{ id: number; error?: { message: string }; data: Result }>) => {
        if (event.data.id !== id) return;
        if (event.data.error) reject(new Error(event.data.error.message));
        else resolve(event.data.data);
      };
      // Exercise ELK's own Worker API, without a second application protocol.
      worker.postMessage({ ...request, id });
    });
    try {
      await send<void>({ cmd: 'register', algorithms: ['layered'] });
      const result = await send<ElkNode>({
        cmd: 'layout', graph: {
          id: 'root', layoutOptions: { 'elk.algorithm': 'layered', 'elk.direction': 'RIGHT' },
          children: [{ id: 'first', width: 100, height: 40 }, { id: 'second', width: 100, height: 40 }],
          edges: [{ id: 'dependency', sources: ['first'], targets: ['second'] }],
        },
      });
      return (result.children ?? []).map(({ id, x, y }) => ({ id, x: x ?? Number.NaN, y: y ?? Number.NaN }));
    } finally {
      worker.terminate();
    }
  }, `${CLOUDFLARE_PREVIEW_ORIGIN}/${workerAsset!}`);

  expect(positions).toHaveLength(2);
  expect(positions.find(({ id }: { id: string }) => id === 'first')!.x)
    .toBeLessThan(positions.find(({ id }: { id: string }) => id === 'second')!.x);
  expect(positions.every(({ x, y }: { x: number; y: number }) => Number.isFinite(x) && Number.isFinite(y))).toBe(true);
});

test('fresh Cloudflare dist bootstraps the Preview Worker', async ({ page }) => {
  const fixturePath = process.env[CLOUDFLARE_PREVIEW_FIXTURE_PATH_VARIABLE];
  if (!fixturePath) throw new Error('Cloudflare preview fixture is unavailable');
  const fixture = decodePublicRouteRegistryFixture(
    await readFile(fixturePath, 'utf8'),
  );
  const browserErrors = captureBrowserErrors(page);
  await routeMissingPrimarySession(page);
  const workerUrls: string[] = [];
  page.on('worker', (worker) => workerUrls.push(worker.url()));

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

  let releaseScripts = () => {};
  let releaseStyles = () => {};
  const scriptsReleased = new Promise<void>((resolve) => { releaseScripts = resolve; });
  const stylesReleased = new Promise<void>((resolve) => { releaseStyles = resolve; });
  await page.route('**/*', async (route) => {
    if (route.request().resourceType() === 'stylesheet') await stylesReleased;
    if (route.request().resourceType() === 'script') await scriptsReleased;
    await route.fallback();
  });
  const progress = page.getByRole('progressbar', { name: /loading/iu });
  const sessionResponse = page.waitForResponse((response) => (
    new URL(response.url()).pathname === '/workshop/api/auth/session'
  ));
  const response = await page.goto('/workshop/configurations', { waitUntil: 'commit' });
  try {
    await expect(progress).toBeVisible({ timeout: 4_000 });
    const animationAdvanced = await progress.evaluate(async (element) => {
      const animation = element.getAnimations({ subtree: true }).find((entry) => entry.playState === 'running');
      if (!animation) return false;
      const start = Number(animation.currentTime);
      await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      return Number(animation.currentTime) > start;
    });
    expect(animationAdvanced).toBe(true);
    releaseScripts();
    await Promise.all([page.waitForLoadState('domcontentloaded'), sessionResponse]);
    await expect(progress).toBeVisible();
  } finally {
    releaseScripts();
    releaseStyles();
  }
  await expect(progress).toBeHidden({ timeout: 4_000 });

  expect(response?.status()).toBe(200);
  await expect(page).toHaveTitle(/Configuration/u);
  await expect(
    page.getByRole('heading', { level: 1, name: "Configuration", exact: true }),
  ).toBeVisible();
  await expect(page.getByText("Select a character card", { exact: true }).first())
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

test('fresh Cloudflare dist loads the private Authoring dashboard route', async ({ page }) => {
  const browserErrors = captureBrowserErrors(page);
  await routeMissingPrimarySession(page);
  const sessionResponse = page.waitForResponse((response) => (
    new URL(response.url()).pathname === '/workshop/api/auth/session'
  ));

  const response = await page.goto('/workshop/dashboard');

  expect(response?.status()).toBe(200);
  await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
  expect((await sessionResponse).status()).toBe(200);
  await expect(page.getByRole('button', { name: "Sign in with Discord" }))
    .toBeVisible();
  expect(browserErrors).toEqual([]);
});

test('fresh Cloudflare dist loads the private Authoring creation route', async ({ page }) => {
  const browserErrors = captureBrowserErrors(page, ['/workshop/create']);
  await routeMissingPrimarySession(page);
  const sessionResponse = page.waitForResponse((response) => (
    new URL(response.url()).pathname === '/workshop/api/auth/session'
  ));

  const response = await page.goto('/workshop/create');

  // A notFound() reached after the loading shell follows Next's streamed 200
  // semantics; the private content remains unavailable and cannot be cached.
  expect(response?.status()).toBe(200);
  expect(response?.headers()['cache-control']).toContain('no-store');
  expect((await sessionResponse).status()).toBe(200);
  await expect(page.getByRole('heading', { level: 1, name: /unavailable/iu })).toBeVisible();
  expect(browserErrors).toEqual([]);
});

test('fresh Cloudflare dist loads the private Review route', async ({ page }) => {
  const reviewApiPathnames = [
    '/workshop/api/review/publications',
    '/workshop/api/review/submissions',
  ] as const;
  const browserErrors = captureBrowserErrors(page, reviewApiPathnames);
  await routeMissingPrimarySession(page);
  const reviewApiResponses = Promise.all(reviewApiPathnames.map(
    (pathname) => page.waitForResponse((response) => (
      new URL(response.url()).pathname === pathname
    )),
  ));

  const response = await page.goto('/workshop/review');

  expect(response?.status()).toBe(200);
  await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
  expect((await reviewApiResponses).map((apiResponse) => apiResponse.status()))
    .toEqual([401, 401]);
  await expect(page.getByRole('button', { name: "Sign in with Discord" }))
    .toBeVisible();
  expect(browserErrors).toEqual([]);
});

test('fresh Cloudflare dist fails the Authoring API closed without a session', async ({
  request,
}) => {
  const response = await request.get('/workshop/api/authoring/dashboard');

  expect(response.status()).toBe(401);
  expect(response.headers()['content-type']).toContain('application/json');
  await expect(response.json()).resolves.toMatchObject({
    schemaVersion: 1,
    data: { code: 'AUTHENTICATION_REQUIRED' },
  });
});

for (const embedded of [false, true]) {
  test(`modal scroll locking preserves page geometry (${embedded ? 'embedded canvas' : 'page'})`, async ({ page }) => {
    await routeMissingPrimarySession(page);
    await page.goto('/workshop/configurations');
    await expect(page.getByRole('button', { name: /^Notifications/u })).toBeEnabled();
    await page.evaluate((embed) => {
      if (embed) document.documentElement.setAttribute('data-embed', '');
    }, embedded);
    await page.addStyleTag({ content: 'body { min-height: 200vh; }' });
    if (!embedded) {
      // Model RemoveScroll's nonzero classic-scrollbar compensation on overlay hosts too.
      await page.addStyleTag({ content: `
        body[data-scroll-locked][data-scroll-locked] {
          margin-right: 16px !important;
          --removed-body-scroll-bar-size: 16px;
        }
      ` });
    }
    await page.evaluate(() => document.fonts.ready);
    const banner = await page.getByRole('banner').elementHandle();
    const main = await page.getByRole('main').elementHandle();
    const sample = (frames = 1) => page.evaluate(async ({ banner, main, frames }) => {
      const samples = [];
      for (let frame = 0; frame < frames; frame += 1) {
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
        samples.push({
          documentWidth: document.documentElement.getBoundingClientRect().width,
          regions: [banner!, main!].map((element) => {
            const rect = element.getBoundingClientRect();
            return { x: rect.x, width: rect.width };
          }),
        });
      }
      return samples;
    }, { banner, main, frames });
    const [baseline] = await sample();

    for (const open of [true, false]) {
      if (open) {
        await page.getByRole('button', { name: "Settings", exact: true }).click();
        await expect(page.getByRole('dialog')).toBeVisible();
      } else {
        await page.keyboard.press('Escape');
        await expect(page.getByRole('dialog')).toHaveCount(0);
      }
      for (const state of await sample(20)) {
        if (!embedded) expect(state.documentWidth).toBe(baseline!.documentWidth);
        state.regions.forEach((region, index) => {
          expect(Math.abs(region.x - baseline!.regions[index]!.x)).toBeLessThan(0.5);
          expect(Math.abs(region.width - baseline!.regions[index]!.width)).toBeLessThan(0.5);
        });
      }
    }
  });
}
