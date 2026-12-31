import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

import { settleAnimations } from '@daoyuan/config/testing/browser-geometry';
import { expect, test, type Page } from '@playwright/test';

import {
  decodePublicRouteRegistryFixture,
} from '../../http/public-route-registry-fixture-file';
import { readCloudflarePreviewWorkerPath } from '../../../deployment/providers/cloudflare';
import {
  CLOUDFLARE_PREVIEW_FIXTURE_PATH_VARIABLE,
  CLOUDFLARE_PREVIEW_ORIGIN,
} from './fixture-contract';
import { messages } from '../../../../src/app/workshop/_lib/application-messages';

const previewHeading = messages.en['localpreviewpageheader.configuration'];
const previewTitle = messages.en['metadata.titleTemplate'].replace('%s', previewHeading);

// Worker file names are hash-only; the built Preview Provider closure names the Preview Worker.
const previewWorkerPath = () => readCloudflarePreviewWorkerPath(fileURLToPath(new URL('../../../..', import.meta.url)));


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

async function routeRegistryIndexFixture(page: Page) {
  const fixturePath = process.env[CLOUDFLARE_PREVIEW_FIXTURE_PATH_VARIABLE];
  if (!fixturePath) throw new Error('Cloudflare preview fixture is unavailable');
  const fixture = decodePublicRouteRegistryFixture(
    await readFile(fixturePath, 'utf8'),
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
  return {
    discoveryUrl: new URL(fixture.currentPathname, CLOUDFLARE_PREVIEW_ORIGIN).href,
    indexUrl,
  };
}

type PreviewWorkerEvent =
  | Readonly<{ type: 'message'; data: unknown }>
  | Readonly<{ type: 'error'; errorEvent: boolean; error: string; message: string; filename: string }>;

test('fresh Cloudflare dist Preview Worker replies keep their exception chain and settle protocol violations', async ({ page }) => {
  await routeMissingPrimarySession(page);
  await page.goto('/workshop/configurations');
  const workerUrl = `${CLOUDFLARE_PREVIEW_ORIGIN}${await previewWorkerPath()}`;

  const { reply, violation } = await page.evaluate(async (url) => {
    const worker = new window.Worker(url, { type: 'module', name: 'daoyuan-workshop-preview' });
    const nextEvent = () => new Promise<PreviewWorkerEvent>((resolve) => {
      const settle = (event: PreviewWorkerEvent) => {
        worker.removeEventListener('message', onMessage);
        worker.removeEventListener('error', onError);
        resolve(event);
      };
      const onMessage = (event: MessageEvent<unknown>) => settle({ type: 'message', data: event.data });
      const onError = (event: Event) => {
        event.preventDefault();
        settle({
          type: 'error',
          errorEvent: event instanceof ErrorEvent,
          error: event instanceof ErrorEvent && event.error === null ? 'null' : 'present',
          message: event instanceof ErrorEvent ? event.message : '',
          filename: event instanceof ErrorEvent ? event.filename : '',
        });
      };
      worker.addEventListener('message', onMessage);
      worker.addEventListener('error', onError);
    });
    try {
      // A Preview request carrying Registry bytes the Worker cannot accept,
      // so its reply carries the acceptance exception.
      worker.postMessage({
        kind: 'bootstrap-registry',
        sessionRevision: 1,
        actionId: 'browser_exception_chain',
        descriptorBytes: new TextEncoder().encode('{'),
        indexBytes: new TextEncoder().encode('{'),
      });
      let replyEvent = await nextEvent();
      while (replyEvent.type === 'message'
        && (replyEvent.data as { kind?: string }).kind === 'progress') {
        replyEvent = await nextEvent();
      }
      // A message that matches none of the Worker's protocols.
      worker.postMessage({ kind: 'bootstrap-registry' });
      return { reply: replyEvent, violation: await nextEvent() };
    } finally {
      worker.terminate();
    }
  }, workerUrl);

  expect(reply).toMatchObject({
    type: 'message',
    data: { kind: 'error', failure: {
      category: 'registry',
      code: 'REGISTRY_INVALID',
      exception: { name: 'RegistryAcceptanceError', omittedCauseCount: 0 },
    } },
  });
  // Native Error cloning drops the cause chain in WebKit; the reply keeps it.
  const exception = (reply as { data: { failure: { exception: {
    causes: readonly { name: string; message: string }[];
  } } } }).data.failure.exception;
  expect(exception.causes.length).toBeGreaterThan(0);
  expect(exception.causes.every(({ name, message }) => name.length > 0 && message.length > 0)).toBe(true);
  // The Worker settles the page's pending request instead of dropping it.
  expect(violation).toEqual({
    type: 'error',
    errorEvent: true,
    error: 'null',
    message: expect.stringContaining('WorkshopPreviewWorkerMessageError'),
    filename: expect.stringContaining('/_next/static/workers/'),
  });
});

test('fresh Cloudflare dist Preview Worker verifies the Registry without native Ed25519', async ({ page }) => {
  await routeMissingPrimarySession(page);
  await page.goto('/workshop/configurations');
  const { descriptorBytes, indexBytes } = decodePublicRouteRegistryFixture(
    await readFile(process.env[CLOUDFLARE_PREVIEW_FIXTURE_PATH_VARIABLE]!, 'utf8'),
  );
  // An older WebView's Worker realm: the native algorithm is missing, so the split fallback chunk has to load.
  const workerUrl = `${CLOUDFLARE_PREVIEW_ORIGIN}${await previewWorkerPath()}`;
  const workerSource = await (await page.request.get(workerUrl)).text();
  await page.route(workerUrl, (route) => route.fulfill({ contentType: 'text/javascript', body: `
    const importKey = crypto.subtle.importKey.bind(crypto.subtle);
    crypto.subtle.importKey = (format, key, algorithm, ...rest) => (algorithm.name ?? algorithm) === 'Ed25519'
      ? Promise.reject(new DOMException('Unrecognized name.', 'NotSupportedError'))
      : importKey(format, key, algorithm, ...rest);
    ${workerSource}` }));

  const replies = await page.evaluate(async ({ url, descriptor, index }) => {
    const worker = new window.Worker(url, { type: 'module' });
    const kinds: string[] = [];
    const settled = (last: string) => new Promise<void>((resolve, reject) => {
      worker.onmessage = ({ data }: MessageEvent<{ kind: string }>) => {
        kinds.push(data.kind);
        if (data.kind === last) resolve();
      };
      worker.onerror = (event) => reject(new Error(event.message));
    });
    try {
      const accepted = settled('state');
      worker.postMessage({ kind: 'bootstrap-registry', sessionRevision: 1, actionId: 'bootstrap',
        descriptorBytes: Uint8Array.from(descriptor), indexBytes: Uint8Array.from(index) });
      await accepted;
      // The fallback chunk shares modules with the Worker's entry. A second copy of the entry would answer twice.
      for (const sessionRevision of [2, 3]) {
        const refused = settled('error');
        worker.postMessage({ kind: 'undo', sessionRevision, actionId: `undo_${sessionRevision}` });
        await refused;
      }
      return kinds;
    } finally {
      worker.terminate();
    }
  }, { url: workerUrl, descriptor: [...descriptorBytes], index: [...indexBytes] });

  expect(replies).toEqual(['progress', 'state', 'progress', 'error', 'progress', 'error']);
});

test('fresh Cloudflare dist keeps the preloader visible until scripts and styles load', async ({ page }) => {
  const browserErrors = captureBrowserErrors(page);
  await routeMissingPrimarySession(page);
  await routeRegistryIndexFixture(page);
  const workerUrls: string[] = [];
  page.on('worker', (worker) => workerUrls.push(worker.url()));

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
  await expect(page).toHaveTitle(previewTitle);
  await expect(page.getByRole('heading', { level: 1, name: previewHeading, exact: true }))
    .toBeVisible();
  await expect(page.getByText('Select a character card', { exact: true }).first())
    .toBeVisible();
  await expect(page.getByRole('main').getByRole('alert')).toHaveCount(0);
  await expect.poll(async () => page.evaluate(() => {
    const scrollingElement = document.scrollingElement;
    return scrollingElement === null
      || scrollingElement.scrollHeight <= scrollingElement.clientHeight + 1;
  })).toBe(true);
  const expectedWorkerPath = await previewWorkerPath();
  await expect.poll(() => workerUrls.some((url) => {
    const workerUrl = new URL(url);
    return workerUrl.origin === CLOUDFLARE_PREVIEW_ORIGIN && workerUrl.pathname === expectedWorkerPath;
  })).toBe(true);
  await expect(page.getByRole('region', { name: 'Notifications', exact: true })
    .getByRole('alertdialog', { includeHidden: true })).toHaveCount(0);
  expect(browserErrors).toEqual([]);
});

test('fresh Cloudflare dist bootstraps the Preview Worker from a completed prefetch', async ({ page }) => {
  const browserErrors = captureBrowserErrors(page, [
    '/workshop/api/admin/navigation',
    '/workshop/api/review/submissions',
  ]);
  await routeMissingPrimarySession(page);
  await routeRegistryIndexFixture(page);
  const workerUrls: string[] = [];
  page.on('worker', (worker) => workerUrls.push(worker.url()));

  await page.goto('/workshop/review');
  await expect(page.getByRole('heading', { name: 'Sign in to manage the Workshop', exact: true })).toBeVisible();
  const fullPrefetch = page.waitForResponse((response) => {
    const url = new URL(response.url());
    return url.pathname.replace(/\.rsc$/u, '') === '/workshop/configurations'
      && (url.searchParams.has('_rsc') || url.pathname.endsWith('.rsc'))
      && response.request().headers()['next-router-prefetch'] === undefined;
  });
  await page.getByRole('button', { name: 'Switch section: Administration', exact: true }).click();
  const target = page.getByRole('link', { name: 'Local preview', exact: true });
  await target.hover();
  const prefetchedResponse = await fullPrefetch;
  expect(prefetchedResponse.status()).toBe(200);
  expect(await prefetchedResponse.finished()).toBeNull();

  let additionalPageRequests = 0;
  await page.route((url) => url.pathname.replace(/\.rsc$/u, '') === '/workshop/configurations', async (route) => {
    additionalPageRequests += 1;
    await route.abort();
  });
  await target.click();
  await expect(page).toHaveTitle(previewTitle);
  await expect(
    page.getByRole('heading', { level: 1, name: previewHeading, exact: true }),
  ).toBeVisible();
  await expect(page.getByText("Select a character card", { exact: true }).first())
    .toBeVisible();
  await expect(page.getByRole('main').getByRole('alert')).toHaveCount(0);
  await expect.poll(async () => page.evaluate(() => {
    const scrollingElement = document.scrollingElement;
    return scrollingElement === null
      || scrollingElement.scrollHeight <= scrollingElement.clientHeight + 1;
  })).toBe(true);

  await expect.poll(() => workerUrls.length).toBeGreaterThan(0);
  const expectedWorkerPath = await previewWorkerPath();
  const previewWorkerUrl = workerUrls.find((url) => new URL(url).pathname === expectedWorkerPath);
  const workerUrl = new URL(previewWorkerUrl!);
  expect(workerUrl.origin).toBe(CLOUDFLARE_PREVIEW_ORIGIN);
  expect(workerUrl.search).toBe('');
  expect(workerUrl.hash).toBe('');
  await expect(page.getByRole('main').getByRole('alert')).toHaveCount(0);
  expect(additionalPageRequests).toBe(0);
  await expect(page.getByRole('region', { name: 'Notifications', exact: true })
    .getByRole('alertdialog', { includeHidden: true })).toHaveCount(0);
  expect(browserErrors).toEqual([]);
});

test('fresh Cloudflare dist shows the known Configuration loading shell before its navigation response', async ({ page }) => {
  const browserErrors = captureBrowserErrors(page, [
    '/workshop/api/admin/navigation',
    '/workshop/api/review/submissions',
    '/workshop/configurations',
  ]);
  await routeMissingPrimarySession(page);
  await routeRegistryIndexFixture(page);
  await page.goto('/workshop/review');
  await expect(page.getByRole('heading', { level: 2, name: 'Sign in to manage the Workshop', exact: true }))
    .toBeVisible();

  let navigationStarted = false;
  let releaseResponse!: () => void;
  const responseHeld = new Promise<void>((resolve) => { releaseResponse = resolve; });
  let heldNavigations = 0;
  await page.route((url) => url.pathname.replace(/\.rsc$/u, '') === '/workshop/configurations'
    && (url.searchParams.has('_rsc') || url.pathname.endsWith('.rsc')), async (route) => {
    if (route.request().headers()['next-router-prefetch'] !== undefined) {
      await route.continue();
    } else if (!navigationStarted) {
      await route.abort('failed');
    } else {
      heldNavigations += 1;
      await responseHeld;
      await route.continue();
    }
  });
  const shellPrefetch = page.waitForResponse((response) => {
    const url = new URL(response.url());
    return url.pathname.replace(/\.rsc$/u, '') === '/workshop/configurations'
      && response.request().headers()['x-vinext-rsc-render-mode'] === 'prefetch-loading-shell';
  });
  const fullPrefetchFailure = page.waitForEvent('requestfailed', {
    predicate: (request) => {
      const url = new URL(request.url());
      return url.pathname.replace(/\.rsc$/u, '') === '/workshop/configurations'
        && request.headers()['next-router-prefetch'] === undefined;
    },
  });
  await page.getByRole('button', { name: 'Switch section: Administration', exact: true }).click();
  const target = page.getByRole('link', { name: 'Local preview', exact: true });
  await target.hover();
  const shellResponse = await shellPrefetch;
  expect(shellResponse.status()).toBe(200);
  expect(await shellResponse.finished()).toBeNull();
  await fullPrefetchFailure;

  try {
    navigationStarted = true;
    await target.click({ noWaitAfter: true });
    await expect.poll(() => heldNavigations).toBeGreaterThan(0);
    await expect(page.getByRole('status', { name: 'Preparing configuration', exact: true }))
      .toBeVisible();
  } finally {
    releaseResponse();
  }
  await expect(page).toHaveURL(`${CLOUDFLARE_PREVIEW_ORIGIN}/workshop/configurations`);
  await expect(page.getByRole('region', { name: previewHeading, exact: true }))
    .toBeVisible();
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
  // The desk opens on its Waiting tab, which reads the queue; the rail reads what the viewer may open.
  const reviewApiPathnames = [
    '/workshop/api/admin/navigation',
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

test('fresh Cloudflare dist keeps admin content while Review loads after public prefetches', async ({ page }) => {
  await page.route('**/api/auth/session', (route) => route.fulfill({ json: { schemaVersion: 2, data: {
    authenticated: true, sessionKey: 's'.repeat(24),
    profile: { username: 'snow', displayName: 'Snow', avatarUrl: null },
    expiresAt: new Date(Date.now() + 60_000).toISOString(),
  } } }));
  await page.route('**/workshop/api/admin/navigation', (route) => route.fulfill({ json: { schemaVersion: 1, data: {
    access: 'reviewer', destinations: ['review', 'packages', 'wiki'],
    counts: { pendingReviews: 0, stalledCleanup: null, failedWikiRuns: 0 },
  } } }));
  await page.route((url) => url.pathname === '/workshop/api/admin/packages', (route) => route.fulfill({
    json: { schemaVersion: 1, data: { items: [], nextCursor: null } },
  }));
  await page.route((url) => url.pathname === '/workshop/api/review/submissions', (route) => route.fulfill({
    json: { schemaVersion: 1, data: {
      allowedPackageTypes: ['mod'], lanes: { waiting: 0, overdue: 0, stale: 0, scripts: 0 },
      items: [], nextCursor: null,
    } },
  }));
  await page.goto('/workshop/admin/packages');
  await expect(page.getByRole('heading', { name: 'Works', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Switch section: Administration', exact: true }).click();
  for (const [pathname, name] of [['/workshop', 'Public directory'], ['/workshop/configurations', 'Local preview']]) {
    const prefetch = page.waitForResponse((response) => {
      const url = new URL(response.url());
      return url.pathname.replace(/\.rsc$/u, '') === pathname
        && (url.searchParams.has('_rsc') || url.pathname.endsWith('.rsc'))
        && response.request().headers()['next-router-prefetch'] === undefined;
    });
    await page.getByRole('link', { name, exact: true }).hover();
    expect(await (await prefetch).finished()).toBeNull();
  }
  await page.keyboard.press('Escape');

  const isReviewRsc = (url: URL) => url.pathname.replace(/\.rsc$/u, '') === '/workshop/review'
    && (url.searchParams.has('_rsc') || url.pathname.endsWith('.rsc'));
  let releaseResponse!: () => void;
  const responseHeld = new Promise<void>((resolve) => { releaseResponse = resolve; });
  await page.route(isReviewRsc, async (route) => {
    await responseHeld;
    await route.continue();
  });
  const navigation = page.waitForRequest((request) => isReviewRsc(new URL(request.url())));
  try {
    await page.getByRole('link', { name: 'Review desk', exact: true }).click({ noWaitAfter: true });
    await navigation;
    // Observe a rendered frame while the destination response is still blocked.
    await page.evaluate(() => new Promise<void>((resolve) => {
      requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
    }));
    await expect(page.getByRole('heading', { name: 'Works', exact: true })).toBeVisible();
  } finally {
    releaseResponse();
  }
  await expect(page.getByRole('heading', { level: 1, name: 'Review desk', exact: true })).toBeVisible();
});

function isWorkshopRsc(url: URL, pathname: string): boolean {
  return url.pathname.replace(/\.rsc$/u, '') === pathname
    && (url.searchParams.has('_rsc') || url.pathname.endsWith('.rsc'));
}

async function settlePrefetchTurn(page: Page): Promise<void> {
  await settleAnimations(page);
  await page.evaluate(() => new Promise<void>((resolve) => {
    requestIdleCallback(() => resolve(), { timeout: 1_000 });
  }));
}

test('fresh Cloudflare dist prefetches protected destinations only on intent and never their content', async ({ page }) => {
  await routeMissingPrimarySession(page);
  await routeRegistryIndexFixture(page);
  await page.mouse.move(1, 1);
  const protectedRequests: Array<{ pathname: string; renderMode: string | null; prefetch: string | null }> = [];
  page.on('request', (request) => {
    const url = new URL(request.url());
    const pathname = url.pathname.replace(/\.rsc$/u, '');
    if (!(url.searchParams.has('_rsc') || url.pathname.endsWith('.rsc'))) return;
    if (!/^\/workshop\/(?:admin|create|dashboard|drafts|review)(?:\/|$)/u.test(pathname)) return;
    const headers = request.headers();
    protectedRequests.push({
      pathname,
      renderMode: headers['x-vinext-rsc-render-mode'] ?? null,
      prefetch: headers['next-router-prefetch'] ?? null,
    });
  });
  await page.goto('/workshop/');
  await expect(page.getByRole('heading', { level: 1, name: 'Public directory', exact: true })).toBeVisible();
  await page.getByRole('button', { name: /^Switch section: /u }).click();
  const menu = page.getByRole('navigation', { name: 'DaoYuan Workshop main navigation' });
  const creation = menu.getByRole('link', { name: 'Creation center', exact: true });
  await expect(creation).toBeVisible();
  const creationPath = new URL((await creation.getAttribute('href'))!, CLOUDFLARE_PREVIEW_ORIGIN).pathname;
  // Opening the menu lets viewport observers run. Complete an unrelated public
  // prefetch to establish that the shared router code can send requests before
  // any protected destination receives intent.
  await settlePrefetchTurn(page);
  const publicPrefetch = page.waitForResponse((response) => isWorkshopRsc(new URL(response.url()), '/workshop/configurations')
    && response.request().headers()['next-router-prefetch'] === undefined);
  await menu.getByRole('link', { name: 'Local preview', exact: true }).hover();
  expect(await (await publicPrefetch).finished()).toBeNull();
  await settlePrefetchTurn(page);
  expect(protectedRequests).toEqual([]);

  // Hovering a protected destination prefetches only its prefetch representation:
  // the loading shell where one exists, otherwise the route tree; never its content.
  const admin = menu.getByRole('link', { name: 'Administration', exact: true });
  const adminPath = new URL((await admin.getAttribute('href'))!, CLOUDFLARE_PREVIEW_ORIGIN).pathname;
  for (const [link, pathname] of [[creation, creationPath], [admin, adminPath]] as const) {
    const prefetch = page.waitForResponse((response) => isWorkshopRsc(new URL(response.url()), pathname)
      && response.request().headers()['next-router-prefetch'] === '1');
    await link.hover();
    expect(await (await prefetch).finished()).toBeNull();
  }
  await settlePrefetchTurn(page);
  expect(protectedRequests).toEqual([
    { pathname: creationPath, renderMode: null, prefetch: '1' },
    { pathname: adminPath, renderMode: 'prefetch-loading-shell', prefetch: '1' },
  ]);
});

test('fresh Cloudflare dist keeps the Registry session across a private route within its grace period', async ({ page }) => {
  await routeMissingPrimarySession(page);
  const { discoveryUrl, indexUrl } = await routeRegistryIndexFixture(page);
  const registryRequests: string[] = [];
  const documentRequests: string[] = [];
  page.on('request', (request) => {
    const url = request.url();
    if (url === discoveryUrl || url === indexUrl) registryRequests.push(url);
    if (request.resourceType() === 'document') documentRequests.push(new URL(url).pathname);
  });

  await page.goto('/workshop/');
  const directory = page.getByRole('heading', { level: 1, name: 'Public directory', exact: true });
  const install = page.getByRole('region', { name: 'Public content' }).getByRole('article').first()
    .getByRole('button', { name: 'Install', exact: true });
  await expect(directory).toBeVisible();
  // The server projection can show cards while the client Registry still loads.
  await expect(install).toBeEnabled();
  documentRequests.splice(0);

  await page.getByRole('button', { name: /^Switch section: /u }).click();
  await page.getByRole('navigation', { name: 'DaoYuan Workshop main navigation' })
    .getByRole('link', { name: 'Creation center', exact: true }).click();
  await expect(page).toHaveURL(`${CLOUDFLARE_PREVIEW_ORIGIN}/workshop/dashboard`);
  await expect(page.getByRole('button', { name: 'Sign in with Discord' })).toBeVisible();

  await page.getByRole('button', { name: /^Switch section: /u }).click();
  await page.getByRole('navigation', { name: 'DaoYuan Workshop main navigation' })
    .getByRole('link', { name: 'Public directory', exact: true }).click();
  await expect(page).toHaveURL(/\/workshop\/?$/u);
  await expect(directory).toBeVisible();
  await expect(install).toBeEnabled();
  expect(documentRequests).toEqual([]);
  // A new session can reuse the immutable Index, but it must fetch discovery.
  expect(registryRequests).toEqual([discoveryUrl, indexUrl]);
});

test('fresh Cloudflare dist fails the Authoring API closed without a session', async ({
  request,
}) => {
  const response = await request.get('/workshop/api/authoring/dashboard/packages');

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
