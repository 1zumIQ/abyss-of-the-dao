import { expect, test, type Locator, type Page } from '@playwright/test';

// Built-artifact guards for Wiki in-app navigation: client transitions keep the
// document, in-region pending states keep their panel box, and a prefetched
// navigation commits without showing a pending placeholder.
const productionBudgetEnabled = process.env.DAOYUAN_PREFETCH_BUDGET_E2E === 'true';

const version = 'v54';
const category = encodeURIComponent('境界体系');
const categoryPath = `/${version}/lore/${category}`;
const entryPath = `${categoryPath}/98-${encodeURIComponent('炼气期')}`;
const characterPath = `/${version}/characters/${encodeURIComponent('林若悠')}`;

/** Marks the current document; a reload or document navigation loses it. */
async function markDocument(page: Page): Promise<void> {
  await page.evaluate(() => {
    Reflect.set(window, '__daoyuanNavigationMarker', true);
  });
}

async function expectSameDocument(page: Page, documentRequests: readonly string[]): Promise<void> {
  expect(documentRequests).toEqual([]);
  expect(await page.evaluate(() => ({
    marker: Reflect.get(window, '__daoyuanNavigationMarker') === true,
    navigations: performance.getEntriesByType('navigation').length,
  }))).toEqual({ marker: true, navigations: 1 });
}

function captureDocumentRequests(page: Page): string[] {
  const requests: string[] = [];
  page.on('request', (request) => {
    if (request.resourceType() === 'document') requests.push(new URL(request.url()).pathname);
  });
  return requests;
}

function isFullRsc(url: URL, pathname: string, headers: Record<string, string>): boolean {
  return url.pathname === pathname && url.searchParams.has('_rsc')
    && headers['x-vinext-rsc-render-mode'] === undefined;
}

async function waitForHydratedShell(page: Page): Promise<void> {
  await expect(page.getByRole('button', {
    name: /^Notifications(?:, \d+ unread)?$/u, includeHidden: true,
  })).toBeEnabled();
}

type RegionSample = {
  rect: { x: number; y: number; width: number; height: number };
  busy: boolean;
  /** A placeholder added after the probe started was painted while busy. */
  placeholderPainted: boolean;
};

/**
 * Samples the region every frame: its box, its busy state, and whether a
 * decorative (aria-hidden) element that did not exist before the probe was
 * painted while the region was busy. Layout shifts are summed including those
 * that follow input, since the click itself is the input.
 */
async function startRegionProbe(region: Locator): Promise<void> {
  await region.evaluate((element) => {
    const known = new WeakSet(element.querySelectorAll('[aria-hidden="true"]'));
    const effectiveOpacity = (node: Element) => {
      let opacity = 1;
      for (let current: Element | null = node; current; current = current.parentElement) {
        opacity *= Number(getComputedStyle(current).opacity);
      }
      return opacity;
    };
    const samples: RegionSample[] = [];
    const shifts: number[] = [];
    const observer = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) shifts.push(Reflect.get(entry, 'value') as number);
    });
    observer.observe({ type: 'layout-shift' });
    let active = true;
    const sample = () => {
      if (!active) return;
      const target = element.isConnected ? element : null;
      if (target) {
        const { x, y, width, height } = target.getBoundingClientRect();
        const busyRoot = target.closest('[aria-busy="true"]') ?? target.querySelector('[aria-busy="true"]');
        const busy = busyRoot !== null;
        const placeholderPainted = busy && [...target.querySelectorAll('[aria-hidden="true"]')].some(
          (candidate) => !known.has(candidate) && candidate.getBoundingClientRect().width > 0
            && effectiveOpacity(candidate) > 0,
        );
        samples.push({ rect: { x, y, width, height }, busy, placeholderPainted });
      }
      requestAnimationFrame(sample);
    };
    requestAnimationFrame(sample);
    Reflect.set(window, '__daoyuanRegionProbe', {
      samples,
      shifts,
      stop: () => { active = false; observer.disconnect(); },
    });
  });
}

async function readRegionProbe(page: Page, stop = false): Promise<{
  samples: RegionSample[];
  layoutShift: number;
}> {
  return page.evaluate((shouldStop) => {
    const probe = Reflect.get(window, '__daoyuanRegionProbe') as {
      samples: RegionSample[];
      shifts: number[];
      stop: () => void;
    };
    if (shouldStop) probe.stop();
    return {
      samples: [...probe.samples],
      layoutShift: probe.shifts.reduce((sum, value) => sum + value, 0),
    };
  }, stop);
}

/** Box movement while the region is pending; it must neither move nor resize. */
function maximumPendingRectDelta(
  samples: readonly RegionSample[],
  baseline: RegionSample['rect'],
): number {
  return Math.max(0, ...samples.filter(({ busy }) => busy).flatMap(({ rect }) => [
    Math.abs(rect.x - baseline.x),
    Math.abs(rect.y - baseline.y),
    Math.abs(rect.width - baseline.width),
    Math.abs(rect.height - baseline.height),
  ]));
}

/** Column movement across the whole navigation; the committed page may change height. */
function maximumColumnDelta(
  samples: readonly RegionSample[],
  baseline: RegionSample['rect'],
): number {
  return Math.max(0, ...samples.flatMap(({ rect }) => [
    Math.abs(rect.x - baseline.x),
    Math.abs(rect.width - baseline.width),
  ]));
}

async function regionRect(region: Locator): Promise<RegionSample['rect']> {
  return region.evaluate((element) => {
    const { x, y, width, height } = element.getBoundingClientRect();
    return { x, y, width, height };
  });
}

/** Holds every full RSC request for one pathname until released. */
async function holdFullRsc(page: Page, pathname: string): Promise<{
  release: () => void;
  held: () => number;
}> {
  let release!: () => void;
  const released = new Promise<void>((resolve) => { release = resolve; });
  let held = 0;
  await page.route((url) => url.pathname === pathname && url.searchParams.has('_rsc'), async (route) => {
    if (isFullRsc(new URL(route.request().url()), pathname, route.request().headers())) {
      held += 1;
      await released;
    }
    await route.fallback();
  });
  return { release, held: () => held };
}

test.describe('production Wiki region navigation', () => {
  test.skip(!productionBudgetEnabled, 'requires a production Wiki artifact');

  test.describe('mobile section navigation', () => {
    test('home, Lore and Fortunes switch without a document navigation', async ({ page }) => {
      await page.goto(`/${version}`);
      await waitForHydratedShell(page);
      await markDocument(page);
      const documentRequests = captureDocumentRequests(page);
      const tabs = page.getByRole('navigation', { name: 'Daoyuan Wiki mobile navigation' });

      const lore = page.getByRole('main', { name: 'Lore', exact: true });
      for (const { link, path, content } of [
        { link: 'Lore', path: `/${version}/lore`, content: lore },
        { link: 'Fortunes', path: `/${version}/fortunes`, content: page.getByRole('main', { name: 'Fortune library' }) },
        { link: 'Lore', path: `/${version}/lore`, content: lore },
        { link: 'Characters', path: `/${version}`, content: page.getByRole('link', { name: /^View .+ details$/u }).first() },
      ]) {
        await tabs.getByRole('link', { name: link, exact: true }).tap();
        await expect(page).toHaveURL(path);
        await expect(content).toBeVisible();
      }
      await page.goBack();
      await expect(page).toHaveURL(`/${version}/lore`);
      await expect(lore).toBeVisible();
      await expectSameDocument(page, documentRequests);
    });
  });

  test.describe('desktop regions', () => {
    test.use({ isMobile: false, hasTouch: false, viewport: { width: 1_280, height: 800 } });

    test('Lore overview, category and entries navigate inside one document', async ({ page }) => {
      await page.mouse.move(1, 1);
      await page.goto(`/${version}/lore`);
      await waitForHydratedShell(page);
      await markDocument(page);
      const documentRequests = captureDocumentRequests(page);
      const reader = page.getByRole('region', { name: 'Lore content' });
      const directory = page.getByRole('navigation', { name: 'Lore directory' });

      await reader.getByRole('link', { name: '境界体系', exact: true }).click();
      await expect(page).toHaveURL(categoryPath);
      await expect(page.getByRole('heading', { level: 1, name: '境界体系', exact: true })).toBeVisible();

      await reader.getByRole('link', { name: '炼气期', exact: true }).first().click();
      await expect(page).toHaveURL(entryPath);
      await expect(page.getByRole('heading', { level: 1, name: '炼气期', exact: true })).toBeVisible();

      await directory.getByRole('link', { name: '筑基期', exact: true }).click();
      await expect(page).toHaveURL(/\/99-%E7%AD%91%E5%9F%BA%E6%9C%9F$/u);
      await expect(page.getByRole('heading', { level: 1, name: '筑基期', exact: true })).toBeVisible();

      await directory.getByRole('link', { name: 'Lore overview', exact: true }).click();
      await expect(page).toHaveURL(`/${version}/lore`);
      await expect(page.getByRole('heading', { level: 1, name: 'Lore', exact: true })).toBeVisible();
      await expectSameDocument(page, documentRequests);
    });

    test('a pending Lore entry keeps the reader box and shows its placeholder in place', async ({ page }) => {
      await page.mouse.move(1, 1);
      await page.goto(categoryPath);
      await waitForHydratedShell(page);
      await markDocument(page);
      const documentRequests = captureDocumentRequests(page);
      const reader = page.getByRole('region', { name: 'Lore content' });
      const target = reader.getByRole('link', { name: '炼气期', exact: true }).first();
      await target.scrollIntoViewIfNeeded();
      const before = await regionRect(reader);
      const hold = await holdFullRsc(page, entryPath);

      await startRegionProbe(reader);
      try {
        await target.click({ noWaitAfter: true });
        await expect.poll(hold.held).toBeGreaterThan(0);
        // The reader reports its pending state and paints its placeholder over
        // the current content while the destination is unresolved.
        await expect(reader).toHaveAttribute('aria-busy', 'true');
        await expect.poll(async () => (await readRegionProbe(page)).samples
          .some(({ placeholderPainted }) => placeholderPainted)).toBe(true);
        await expect(page).toHaveURL(categoryPath);
        const pending = await readRegionProbe(page);
        expect(pending.samples.some(({ busy }) => busy)).toBe(true);
        expect(maximumPendingRectDelta(pending.samples, before)).toBeLessThanOrEqual(1);
        expect(pending.layoutShift).toBeLessThan(0.01);
      } finally {
        hold.release();
      }

      await expect(page).toHaveURL(entryPath);
      await expect(page.getByRole('heading', { level: 1, name: '炼气期', exact: true })).toBeVisible();
      await expect(reader).not.toHaveAttribute('aria-busy', 'true');
      const settled = await readRegionProbe(page, true);
      expect(maximumPendingRectDelta(settled.samples, before)).toBeLessThanOrEqual(1);
      expect(maximumColumnDelta(settled.samples, before)).toBeLessThanOrEqual(1);
      await expectSameDocument(page, documentRequests);
    });

    test('a prefetched Lore entry commits without a pending placeholder', async ({ page }) => {
      await page.mouse.move(1, 1);
      await page.goto(categoryPath);
      await waitForHydratedShell(page);
      const reader = page.getByRole('region', { name: 'Lore content' });
      const target = reader.getByRole('link', { name: '炼气期', exact: true }).first();
      await target.scrollIntoViewIfNeeded();
      const before = await regionRect(reader);

      const prefetched = page.waitForResponse((response) => isFullRsc(
        new URL(response.url()), entryPath, response.request().headers(),
      ));
      await target.hover();
      expect(await (await prefetched).finished()).toBeNull();

      await startRegionProbe(reader);
      await target.click();
      await expect(page).toHaveURL(entryPath);
      await expect(page.getByRole('heading', { level: 1, name: '炼气期', exact: true })).toBeVisible();
      const { samples, layoutShift } = await readRegionProbe(page, true);
      expect(samples.some(({ placeholderPainted }) => placeholderPainted)).toBe(false);
      expect(maximumPendingRectDelta(samples, before)).toBeLessThanOrEqual(1);
      expect(maximumColumnDelta(samples, before)).toBeLessThanOrEqual(1);
      expect(layoutShift).toBeLessThan(0.01);
    });

    test('a pending character switch keeps the shell box and shows its placeholder in place', async ({ page }) => {
      await page.mouse.move(1, 1);
      await page.goto(characterPath);
      await waitForHydratedShell(page);
      await markDocument(page);
      const documentRequests = captureDocumentRequests(page);
      const shell = page.getByRole('main', { name: '林若悠 detail page', exact: true })
        .getByRole('article').first();
      const next = page.getByRole('link').filter({ hasText: 'Next character' });
      await next.scrollIntoViewIfNeeded();
      const nextPath = new URL((await next.getAttribute('href'))!, page.url()).pathname;
      const nextName = (await next.textContent())!.replace('Next character', '').trim();
      const before = await regionRect(shell);

      const hold = await holdFullRsc(page, nextPath);
      await startRegionProbe(shell);
      try {
        await next.click({ noWaitAfter: true });
        await expect.poll(hold.held).toBeGreaterThan(0);
        await expect(shell).toHaveAttribute('aria-busy', 'true');
        await expect.poll(async () => (await readRegionProbe(page)).samples
          .some(({ placeholderPainted }) => placeholderPainted)).toBe(true);
        await expect(page).toHaveURL(characterPath);
        const pending = await readRegionProbe(page);
        expect(pending.samples.some(({ busy }) => busy)).toBe(true);
        expect(maximumPendingRectDelta(pending.samples, before)).toBeLessThanOrEqual(1);
        expect(pending.layoutShift).toBeLessThan(0.01);
      } finally {
        hold.release();
      }
      await expect(page).toHaveURL(nextPath);
      await expect(page.getByRole('heading', { level: 1, name: nextName, exact: true })).toBeVisible();
      await readRegionProbe(page, true);
      await expectSameDocument(page, documentRequests);
    });

    test('prefetched character previous and next commit without a pending placeholder', async ({ page }) => {
      await page.mouse.move(1, 1);
      await page.goto(characterPath);
      await waitForHydratedShell(page);
      await markDocument(page);
      const documentRequests = captureDocumentRequests(page);
      const shell = page.getByRole('main', { name: '林若悠 detail page', exact: true })
        .getByRole('article').first();
      const next = page.getByRole('link').filter({ hasText: 'Next character' });
      await next.scrollIntoViewIfNeeded();
      const nextPath = new URL((await next.getAttribute('href'))!, page.url()).pathname;
      const nextName = (await next.textContent())!.replace('Next character', '').trim();
      const before = await regionRect(shell);

      const prefetched = page.waitForResponse((response) => isFullRsc(
        new URL(response.url()), nextPath, response.request().headers(),
      ));
      await next.hover();
      expect(await (await prefetched).finished()).toBeNull();
      await startRegionProbe(shell);
      await next.click();
      await expect(page).toHaveURL(nextPath);
      await expect(page.getByRole('heading', { level: 1, name: nextName, exact: true })).toBeVisible();
      const { samples, layoutShift } = await readRegionProbe(page, true);
      expect(samples.some(({ placeholderPainted }) => placeholderPainted)).toBe(false);
      expect(maximumPendingRectDelta(samples, before)).toBeLessThanOrEqual(1);
      expect(maximumColumnDelta(samples, before)).toBeLessThanOrEqual(1);
      expect(layoutShift).toBeLessThan(0.01);

      const previous = page.getByRole('link').filter({ hasText: 'Previous character' });
      await expect(previous).toHaveAttribute('href', characterPath);
      await previous.click();
      await expect(page).toHaveURL(characterPath);
      await expect(page.getByRole('heading', { level: 1, name: '林若悠', exact: true })).toBeVisible();
      await expectSameDocument(page, documentRequests);
    });
  });

  // Ceilings leave headroom over the trimmed payloads (recorded in the commit
  // that introduced them); they catch full Lore bodies or whole-version
  // character lists returning to these pages, not ordinary content growth.
  for (const { name, path, ceiling } of [
    { name: 'Lore category', path: categoryPath, ceiling: 96_000 },
    { name: 'Lore entry', path: entryPath, ceiling: 88_000 },
    { name: 'character detail', path: characterPath, ceiling: 72_000 },
  ]) {
    test(`${name} RSC stays under its payload ceiling`, async ({ request }) => {
      const response = await request.get(`${path}?_rsc`, {
        headers: { RSC: '1', Cookie: 'daoyuan.locale=en' },
      });
      expect(response.status()).toBe(200);
      expect(response.headers()['content-type']).toContain('text/x-component');
      expect((await response.body()).byteLength).toBeLessThan(ceiling);
    });
  }
});
