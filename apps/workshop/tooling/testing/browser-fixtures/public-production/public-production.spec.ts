import { mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

import {
  expect,
  test,
  type Locator,
  type Page,
} from '@playwright/test';

import {
  decodePublicRouteRegistryFixture,
} from '../../http/public-route-registry-fixture-file';
import {
  PUBLIC_PRODUCTION_FIXTURE_PATH_VARIABLE,
} from './fixture-contract';
import { registryMessages } from '@daoyuan/registry/messages';
import { messages } from '../../../../src/app/workshop/_lib/application-messages';

const previewHeading = messages.en['localpreviewpageheader.configuration'];
const previewTitle = messages.en['metadata.titleTemplate'].replace('%s', previewHeading);

const SCREENSHOT_DIRECTORY =
  '/tmp/daoyuan-workshop-public-production-screenshots';
const FIXTURE_PACKAGE_ID =
  'mod:pub_v1_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.http_semantics';
const FIXTURE_PACKAGE_PATH = `/workshop/packages/${encodeURIComponent(
  FIXTURE_PACKAGE_ID,
)}`;
const SESSION_PATHNAMES = [
  '/api/auth/session',
  '/workshop/api/auth/session',
] as const;

function captureBrowserErrors(
  page: Page,
  expectedMissingSessionOrigin?: string,
): string[] {
  const errors: string[] = [];
  page.on('console', (message) => {
    const locationUrl = message.location().url;
    const expectedResponseFailure = message.type() === 'error'
      && message.text().startsWith('Failed to load resource:')
      && expectedMissingSessionOrigin !== undefined
      && locationUrl.startsWith(expectedMissingSessionOrigin)
      && new URL(locationUrl).pathname === SESSION_PATHNAMES[0];
    if (
      (message.type() === 'error' || message.type() === 'warning')
      && !expectedResponseFailure
    ) {
      errors.push(`${message.type()}: ${message.text()}`);
    }
  });
  page.on('pageerror', (error) => {
    errors.push(`pageerror: ${error.message}`);
  });
  return errors;
}

async function routePublicClientFixtures(
  page: Page,
  origin: string,
): Promise<void> {
  // Wiki owns the primary session endpoint and is absent from this isolated
  // Workshop fixture. Exercise the same missing-primary fallback on both runtimes.
  await page.route(`${origin}/api/auth/session`, (route) => route.fulfill({
    body: '',
    headers: { 'cache-control': 'no-store' },
    status: 404,
  }));
  const fixturePath = process.env[PUBLIC_PRODUCTION_FIXTURE_PATH_VARIABLE];
  if (!fixturePath) {
    throw new Error('Public production Registry fixture is unavailable');
  }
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
      'access-control-allow-origin': origin,
      'cache-control': 'public, max-age=31536000, immutable',
      'content-type': 'application/json',
      etag: '"public-production-index"',
    },
    status: 200,
  }));
}

async function routeEmptyDownloadCounts(page: Page): Promise<void> {
  await page.route('**/workshop/api/registry/downloads/counts?*', (route) => (
    route.fulfill({
      body: JSON.stringify({
        schemaVersion: 1,
        data: {
          asOf: '2026-07-27T00:00:00.000Z',
          // An omitted package reads as a failed count, so every requested one is answered.
          items: new URL(route.request().url()).searchParams.getAll('packageId')
            .sort()
            .map((packageId) => ({ packageId, downloadCount: 0 })),
        },
      }),
      contentType: 'application/json',
      status: 200,
    })
  ));
}

async function expectHealthyViewport(page: Page): Promise<void> {
  await expect(page.locator('[data-nextjs-dialog-overlay]')).toHaveCount(0);
  await expect.poll(async () => page.evaluate(() => (
    document.documentElement.scrollWidth
      <= document.documentElement.clientWidth + 1
  ))).toBe(true);
}

async function saveScreenshot(page: Page, name: string): Promise<void> {
  await mkdir(SCREENSHOT_DIRECTORY, { recursive: true });
  await page.screenshot({
    animations: 'disabled',
    fullPage: false,
    path: join(SCREENSHOT_DIRECTORY, `${name}.png`),
  });
}

// Ordinary mobile controls share the 36px control scale.
async function expectMinimumControlSize(locator: Locator): Promise<void> {
  const box = await locator.boundingBox();
  expect(box, 'Expected the control to be visible').not.toBeNull();
  expect(box?.width).toBeGreaterThanOrEqual(36);
  expect(box?.height).toBeGreaterThanOrEqual(36);
}

async function expectDirectoryCardsSeparated(
  page: Page,
  expectedGap?: number,
): Promise<number> {
  const cards = page
    .getByRole('region', { name: "Public content" })
    .getByRole('article');
  // Card reveal transforms affect bounding rectangles. Measure spacing only
  // after the grid reveal settles, rather than during an intermediate frame.
  await expect.poll(async () => cards.evaluateAll((elements) => (
    elements.length > 0
    && elements.every((card) => card.getBoundingClientRect().height > 0)
    && elements.every((card) => getComputedStyle(card).transform === 'none')
  ))).toBe(true);
  const bounds = await cards.evaluateAll((elements) => (
    elements.map((card) => {
      const box = card.getBoundingClientRect();
      return { bottom: box.bottom, top: box.top, left: box.left, right: box.right };
    }).sort((left, right) => left.top - right.top)
  ));

  expect(bounds.length).toBeGreaterThan(1);
  // Masonry can have multiple columns even on mobile; compare vertical
  // neighbours only when their horizontal ranges overlap.
  const gaps = bounds.flatMap((card, index) => {
    const next = bounds.slice(index + 1).find((candidate) => (
      candidate.left < card.right && candidate.right > card.left
    ));
    return next ? [next.top - card.bottom] : [];
  });
  expect(gaps.length).toBeGreaterThan(0);
  const referenceGap = expectedGap ?? gaps[0];
  gaps.forEach((gap, index) => {
    expect(
      gap,
      `Directory cards ${index + 1} and ${index + 2} overlap`,
    ).toBeGreaterThanOrEqual(0);
    expect(
      Math.abs(gap - referenceGap),
      `Directory cards ${index + 1} and ${index + 2} have an inconsistent gap`,
    ).toBeLessThanOrEqual(1);
  });
  return referenceGap;
}

async function expectCompactDesktopPackageHero(page: Page): Promise<void> {
  const title = page.getByRole('heading', {
    level: 1,
    name: /HTTP semantics fixture/u,
  });
  const hero = page.locator('header').filter({ has: title });
  // The hero shows the package's own name and keeps the whole ID as its title.
  const packageId = hero.getByTitle(FIXTURE_PACKAGE_ID, { exact: true });
  const size = page.getByText(/^Size/u);
  const downloadCount = page.getByLabel(/Download count/u);
  const actions = page.getByRole('group', { name: "Installation plan for this version" });
  const actionStatus = page.getByRole('status').filter({
    hasText: /Not installed/u,
  });
  const contentComposition = hero.getByRole('navigation', {
    name: "Content breakdown",
  });
  const releaseContent = page.getByRole('region', { name: registryMessages.en.release_notes });

  // Desktop back navigation is projected into the topbar after hydration.
  // Without JavaScript, the server-rendered Wiki link remains available.
  const wikiNavigation = page.getByRole('link', { name: "Back to Wiki" });
  await expect(wikiNavigation).toBeVisible();
  await expect(wikiNavigation).toHaveAttribute('href', '/');
  await expect(hero).toBeVisible();
  await expect(title).toBeVisible();
  await expect(packageId).toBeVisible();
  await expect(packageId).toHaveText('http_semantics');
  await expect(size).toBeVisible();
  await expect(downloadCount).toBeVisible();
  await expect(actions).toBeVisible();
  await expect(actionStatus).toBeVisible();
  await expect(contentComposition).toBeVisible();
  await expect(releaseContent).toBeVisible();

  const [heroBox, titleBox, actionsBox, contentCompositionBox, releaseContentBox] =
    await Promise.all([
      hero.boundingBox(),
      title.boundingBox(),
      actions.boundingBox(),
      contentComposition.boundingBox(),
      releaseContent.boundingBox(),
    ]);

  const overlaps = (
    first: NonNullable<typeof titleBox>,
    second: NonNullable<typeof titleBox>,
  ) => (
    first.x < second.x + second.width
    && first.x + first.width > second.x
    && first.y < second.y + second.height
    && first.y + first.height > second.y
  );
  expect(overlaps(titleBox!, actionsBox!)).toBe(false);
  expect(overlaps(titleBox!, contentCompositionBox!)).toBe(false);
  expect(overlaps(actionsBox!, contentCompositionBox!)).toBe(false);
  expect(releaseContentBox!.y).toBeGreaterThanOrEqual(
    heroBox!.y + heroBox!.height,
  );
}

test('the client preview surface is responsive and keyboard operable', async ({
  page,
}, testInfo) => {
  test.skip(!testInfo.project.name.endsWith('-config'));
  const baseURL = testInfo.project.use.baseURL;
  if (typeof baseURL !== 'string') {
    throw new TypeError('Public production base URL is unavailable');
  }
  const origin = new URL(baseURL).origin;
  const browserErrors = captureBrowserErrors(page, origin);
  await routePublicClientFixtures(page, origin);
  const sessionResponses = Promise.all(SESSION_PATHNAMES.map(
    (pathname) => page.waitForResponse((response) => {
      const url = new URL(response.url());
      return url.origin === origin && url.pathname === pathname;
    }),
  ));
  const previewWorker = page.waitForEvent('worker');
  const response = await page.goto('/workshop/configurations');

  expect(response?.status()).toBe(200);
  expect((await sessionResponses).map((sessionResponse) => (
    sessionResponse.status()
  ))).toEqual([404, 200]);
  await expect(page).toHaveTitle(previewTitle);
  await expectHealthyViewport(page);
  const configurationHeading = page.getByRole('heading', {
    level: 1,
    name: previewHeading,
  });
  await expect(configurationHeading).toHaveCount(1);
  await expect(configurationHeading).toBeVisible();
  // This page starts its preview session on mount, independently of the shell.
  await previewWorker;

  if (testInfo.project.name.startsWith('mobile-')) {
    // Phones: the page task sits in the shell's dock, and ⋯ opens and closes from the keyboard.
    const fileAction = page.getByRole('toolbar', { name: 'Page actions' })
      .getByRole('button', { name: "Select JSON file", exact: true });
    await expect(fileAction).toBeVisible();
    const menuTrigger = page.getByRole('button', { name: "Open filters and settings", exact: true });
    await expectMinimumControlSize(menuTrigger);
    await menuTrigger.focus();
    await page.keyboard.press('Enter');
    const menu = page.getByRole('menu');
    await expect(menu).toBeVisible();
    await saveScreenshot(page, testInfo.project.name);
    await page.keyboard.press('Escape');
    await expect(menu).toBeHidden();
    await expect(menuTrigger).toBeFocused();
    expect(await page.evaluate(() => document.documentElement.scrollHeight - innerHeight)).toBeLessThanOrEqual(1);
  } else {
    // Desktop: the empty workbench asks for a card, and the inspector tabs follow the arrow keys.
    await expect(page.getByRole('heading', { name: 'Select a character card', exact: true })).toBeVisible();
    await expect(page.getByText("Select JSON file", { exact: true }).filter({ visible: true }).first()).toBeVisible();
    const details = page.getByRole('tab', { name: 'Details', exact: true });
    const checks = page.getByRole('tab', { name: /^Checks/u });
    await details.focus();
    await page.keyboard.press('ArrowRight');
    await expect(checks).toBeFocused();
    await expect(checks).toHaveAttribute('aria-selected', 'true');
    await expect.poll(async () => checks.evaluate((element) => (
      element.matches(':focus-visible')
    ))).toBe(true);
    await saveScreenshot(page, testInfo.project.name);
  }

  if (testInfo.project.name.includes('-a11y-')) {
    expect(await page.evaluate(() => (
      matchMedia('(forced-colors: active)').matches
    ))).toBe(true);
    expect(await page.evaluate(() => (
      matchMedia('(prefers-reduced-motion: reduce)').matches
    ))).toBe(true);
  }

  if (testInfo.project.name === 'desktop-config') {
    // The no-scroll workbench absorbs a taller header instead of scrolling the page.
    await page.setViewportSize({ width: 1280, height: 450 });
    await page.getByRole('banner').evaluate((header) => {
      header.style.paddingBlockEnd = `calc(${getComputedStyle(header).paddingBlockEnd} + 1rem)`;
    });
    await expect.poll(async () => page.evaluate(() => document.documentElement.scrollHeight - innerHeight))
      .toBeLessThanOrEqual(1);
  }

  expect(browserErrors).toEqual([]);
});

test('the empty directory stays aligned when the desktop header grows', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop-config');
  const origin = new URL(testInfo.project.use.baseURL!).origin;
  await routePublicClientFixtures(page, origin);
  await page.goto('/workshop?query=zz-no-matching-content-zz');

  const results = page.getByRole('region', { name: 'Filtered results' });
  const preview = page.getByRole('region', { name: 'Preview', exact: true });
  await expect(results.getByText('No matching works', { exact: true })).toBeVisible();
  await expect(preview).toBeVisible();
  await page.getByRole('banner').evaluate((header) => {
    header.style.paddingBlockEnd = `calc(${getComputedStyle(header).paddingBlockEnd} + 1rem)`;
  });

  await expect.poll(async () => {
    const [filters, panel, dock, gap] = await Promise.all([
      page.getByRole('complementary', { name: 'Directory filters' }).boundingBox(),
      results.boundingBox(),
      preview.boundingBox(),
      page.getByRole('main').evaluate((main) => parseFloat(getComputedStyle(main).rowGap)),
    ]);
    // The in-flow preview dock shares this column; results end just above it.
    return Math.max(
      Math.abs(filters!.y + filters!.height - dock!.y - dock!.height),
      Math.abs(dock!.y - panel!.y - panel!.height - gap),
    );
  }).toBeLessThan(1);
  expect(await page.evaluate(() => document.documentElement.scrollHeight - innerHeight)).toBeLessThanOrEqual(1);
});

test('a downloads-sorted deep link hydrates on the loading shell and then reveals the grid', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop-config');
  const baseURL = testInfo.project.use.baseURL;
  if (typeof baseURL !== 'string') {
    throw new TypeError('Public production base URL is unavailable');
  }
  const origin = new URL(baseURL).origin;
  const browserErrors = captureBrowserErrors(page, origin);
  await routePublicClientFixtures(page, origin);
  await routeEmptyDownloadCounts(page);

  const response = await page.goto('/workshop?sort=downloads');

  expect(response?.status()).toBe(200);
  await expect(
    page.getByRole('region', { name: "Public content", exact: true }).getByRole('article').first(),
  ).toBeVisible();
  // Hydration must match the ISR shell with its skeleton and hidden grid; structural mismatch produces a console error.
  expect(browserErrors).toEqual([]);
});

for (const { directory, via, copy } of [
  { directory: '/workshop', via: 'browser', copy: registryMessages.en },
  { directory: '/workshop/zh', via: 'link', copy: registryMessages.zh },
] as const) {
  test(`returning from a package page via the ${via} restores the scrolled directory in its chosen sort at once`, async ({
    page, baseURL,
  }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop-config');
    if (!baseURL) throw new TypeError('Public production base URL is unavailable');
    const origin = new URL(baseURL).origin;
    await routePublicClientFixtures(page, origin);
    await routeEmptyDownloadCounts(page);

    await page.goto(directory);
    const content = page.getByRole('region', { name: copy.public_content, exact: true });
    await expect(content.getByRole('article').first()).toBeVisible();
    const latest = page.getByRole('radio', { name: copy.sort_by_publication_date, exact: true })
      .filter({ visible: true });
    await latest.click();
    await expect(latest).toBeChecked();
    await expect(page).toHaveURL(/[?&]sort=latest/u);

    // A package from the middle of the sorted directory. At its end the page sits at its bottom scroll limit,
    // which the sticky preview dock lowers when it grows as it loads, so the saved position may no longer exist.
    const packageLinks = content.locator(`a[href^="${directory}/packages/"]`);
    const packageHref = await packageLinks.nth(Math.floor((await packageLinks.count()) / 2)).getAttribute('href');
    if (!packageHref) throw new Error('Expected a package in the sorted directory');
    const selected = content.locator(`a[href="${packageHref}"]`).first();
    await selected.scrollIntoViewIfNeeded();
    // The position to restore is the one at the click, which the router saves. Playwright scrolls again before
    // clicking when the sticky preview dock, which grows as it loads, covers the card.
    await page.evaluate(() => {
      addEventListener('click', () => {
        (window as Window & { __scrollAtClick?: number }).__scrollAtClick = window.scrollY;
      }, { capture: true, once: true });
    });
    await selected.click();
    const scrollBeforeOpening = await page.evaluate(() => (window as Window & { __scrollAtClick?: number }).__scrollAtClick);
    expect(scrollBeforeOpening).toBeGreaterThan(0);
    await expect(page).toHaveURL(packageHref);
    await expect(content).toHaveCount(0);

    // The sort is a shallow URL update, so this history entry is restored from the router's saved tree. No
    // render after the return may show another sort, not even one replaced before the next paint: mounting in
    // the default order rearranges the grid and loses the scroll position. Attribute records keep the old
    // value, so a sort that was checked and corrected within one task is still seen.
    await page.evaluate((sortLabels: string[]) => {
      const seen = new Set<string>();
      (window as Window & { __checkedSorts?: Set<string> }).__checkedSorts = seen;
      const note = (radio: Element) => {
        const label = radio.getAttribute('aria-label') ?? '';
        if (sortLabels.includes(label)) seen.add(label);
      };
      new MutationObserver((records) => {
        for (const record of records) {
          if (record.type === 'attributes' && record.oldValue === 'true' && record.target instanceof Element) {
            note(record.target);
          }
        }
        document.querySelectorAll('[role="radio"][aria-checked="true"]').forEach(note);
      }).observe(document.documentElement, {
        attributeFilter: ['aria-checked'],
        attributeOldValue: true,
        childList: true,
        subtree: true,
      });
    }, [copy.sort_by_publication_date, copy.random_sort, copy.sort_by_downloads]);
    if (via === 'browser') await page.goBack();
    else await page.getByRole('link', { name: copy.back_to_directory, exact: true }).click();
    await expect(page).toHaveURL(`${directory}?sort=latest`);
    await expect(latest).toBeChecked();
    await expect(selected).toBeInViewport();
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(scrollBeforeOpening);
    expect(await page.evaluate(() => [
      ...((window as Window & { __checkedSorts?: Set<string> }).__checkedSorts ?? []),
    ])).toEqual([copy.sort_by_publication_date]);
  });
}

test('directory content links stay idle until intent and still navigate', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop-config');
  const baseURL = testInfo.project.use.baseURL;
  if (typeof baseURL !== 'string') {
    throw new TypeError('Public production base URL is unavailable');
  }
  const origin = new URL(baseURL).origin;
  const browserErrors = captureBrowserErrors(page, origin);
  await routePublicClientFixtures(page, origin);
  await routeEmptyDownloadCounts(page);
  await page.mouse.move(0, 0);
  const contentRequests: string[] = [];
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (url.searchParams.has('_rsc') && /^\/workshop\/(?:packages|publishers)\//u.test(url.pathname)) {
      contentRequests.push(url.pathname);
    }
  });

  const response = await page.goto('/workshop');

  expect(response?.status()).toBe(200);
  const cards = page.getByRole('region', { name: "Public content", exact: true }).getByRole('article');
  await expect(cards.first()).toBeVisible();
  await page.waitForTimeout(1_500);
  await page.mouse.wheel(0, 800);
  await page.waitForTimeout(500);
  await page.mouse.wheel(0, -800);
  await page.waitForTimeout(500);
  expect(contentRequests).toEqual([]);

  const hovered = cards.first().getByRole('heading').getByRole('link');
  const hoveredPath = await hovered.getAttribute('href');
  await hovered.hover();
  await expect.poll(() => contentRequests).toContain(hoveredPath);
  expect(new Set(contentRequests)).toEqual(new Set([hoveredPath]));

  const focused = cards.nth(1).getByRole('heading').getByRole('link');
  const focusedPath = await focused.getAttribute('href');
  await focused.focus();
  await expect.poll(() => contentRequests).toContain(focusedPath);
  expect(new Set(contentRequests)).toEqual(new Set([hoveredPath, focusedPath]));
  // Checked before navigating: the package page's download read has no backend in this fixture.
  expect(browserErrors).toEqual([]);

  await hovered.click();
  await expect(page).toHaveURL(new RegExp(`${hoveredPath}$`, 'u'));
});

test('the mobile directory keeps variable-height cards separated while scrolling', async ({
  page,
  browserName,
}, testInfo) => {
  test.skip(!['mobile-320-config', 'mobile-webkit-directory'].includes(testInfo.project.name));
  const baseURL = testInfo.project.use.baseURL;
  if (typeof baseURL !== 'string') {
    throw new TypeError('Public production base URL is unavailable');
  }
  const origin = new URL(baseURL).origin;
  const browserErrors = captureBrowserErrors(page, origin);
  await routePublicClientFixtures(page, origin);
  await routeEmptyDownloadCounts(page);

  const response = await page.goto('/workshop');

  expect(response?.status()).toBe(200);
  await expect(page).toHaveTitle(/Public directory/u);
  await expect(
    page.getByRole('region', { name: "Public content", exact: true }).getByRole('article').first(),
  ).toBeVisible();
  await expectHealthyViewport(page);
  const expectedGap = await expectDirectoryCardsSeparated(page);
  const scroll = (deltaY: number) => browserName === 'webkit'
    ? page.evaluate((y) => window.scrollBy(0, y), deltaY)
    : page.mouse.wheel(0, deltaY);

  for (let sample = 0; sample < 8; sample += 1) {
    await scroll(200);
    await page.waitForTimeout(100);
    await expectDirectoryCardsSeparated(page, expectedGap);
  }
  await expect.poll(() => page.evaluate(() => window.scrollY))
    .toBeGreaterThan(900);
  await saveScreenshot(page, `${testInfo.project.name}-variable-height-directory`);

  for (let sample = 0; sample < 8; sample += 1) {
    await scroll(-200);
    await page.waitForTimeout(100);
    await expectDirectoryCardsSeparated(page, expectedGap);
  }
  await expect.poll(() => page.evaluate(() => window.scrollY))
    .toBeLessThan(100);
  expect(browserErrors).toEqual([]);
});

test('browse a package, read one Regex and search entries without fetching a release document', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop-config');
  const origin = new URL(testInfo.project.use.baseURL!).origin;
  await routePublicClientFixtures(page, origin);
  await routeEmptyDownloadCounts(page);
  await page.route('**/api/v1/workshop-wiki/visibility', (route) => route.fulfill({ status: 404 }));
  const documents: string[] = [];
  const reads: URL[] = [];
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (url.pathname.endsWith('/release-document.json')) documents.push(url.pathname);
    if (url.pathname.endsWith('/browse')) reads.push(url);
  });

  await page.goto(FIXTURE_PACKAGE_PATH);
  await expect(page.getByRole('heading', { name: 'Harbour guide' })).toBeVisible();
  await page.getByRole('button', { name: /Workshop slot 1/u }).click();
  await expect(page.getByRole('dialog', { name: 'Workshop slot 1' })).toBeVisible();
  expect(reads.map((url) => url.searchParams.get('kind'))).toEqual(['entry-detail']);

  await page.goto('/workshop?query=lighthouse&searchMode=detailed');
  await expect(page.getByRole('article')).toHaveCount(1);
  await expect(page.getByRole('article')).toContainText('HTTP semantics fixture');
  await expect(page.getByRole('region', { name: registryMessages.en.entry_search_status })).toBeHidden();
  expect(reads.slice(1).some((url) => url.searchParams.get('kind') === 'search')).toBe(true);
  expect(reads.every((url) => !url.search.includes('lighthouse'))).toBe(true);
  expect(documents).toEqual([]);
});

test('the no-JavaScript public path defers directory filters to client state and navigates with real HTTP pages', async ({
  page,
}, testInfo) => {
  test.skip(!testInfo.project.name.endsWith('-public-no-javascript'));
  const browserErrors = captureBrowserErrors(page);
  const response = await page.goto(
    '/workshop?query=HTTP%20semantics%20fixture&type=mod',
  );

  expect(response?.status()).toBe(200);
  await expect(page).toHaveTitle(/Public directory/u);
  // Client URL state owns directory search/filters. Without JavaScript the
  // document keeps the directory's first page; the client filters it when enabled.
  await expect(page.getByRole('article')).toHaveCount(12);
  await expect(page.getByRole('status').filter({ hasText: "Sorting…" })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: "Finding public content" }))
    .toHaveCount(0);
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expectHealthyViewport(page);

  // Public navigation without JavaScript still loads the server-rendered package detail over HTTP.
  if (testInfo.project.name === 'desktop-public-no-javascript') {
    await page.setViewportSize({ width: 1_030, height: 1_078 });
  }
  await page.goto(FIXTURE_PACKAGE_PATH);
  await expect(page).toHaveURL(FIXTURE_PACKAGE_PATH);
  await expect(
    page.getByRole('heading', { level: 1 })
      .filter({ hasText: 'HTTP semantics fixture' }),
  ).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Harbour guide' })).toBeVisible();
  await expect(page.getByRole('button', { name: /Harbour records/u })).toBeVisible();
  await expectHealthyViewport(page);
  if (testInfo.project.name === 'desktop-public-no-javascript') {
    await expectCompactDesktopPackageHero(page);
  }
  await saveScreenshot(page, testInfo.project.name);
  expect(browserErrors).toEqual([]);
});
