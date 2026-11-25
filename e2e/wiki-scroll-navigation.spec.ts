import { expect, test, type Page } from '@playwright/test';
import { DEFAULT_VERSION_KEY } from '@daoyuan/content/versioning';
import { waitForSettledPage } from './fixtures/settle';

const defaultGalleryPath = `/${DEFAULT_VERSION_KEY}`;

test.use({ isMobile: false, hasTouch: false });

async function openMainNavigation(page: Page) {
  await page.mouse.wheel(0, -120);
  const trigger = page.getByRole('button')
    .and(page.locator('[aria-haspopup="dialog"]')).first();
  await expect(trigger).toBeInViewport();
  await trigger.click();
  return page.getByRole('dialog').getByRole('navigation');
}

type BackgroundRect = {
  x: number;
  y: number;
  width: number;
};

type ModalBackgroundGeometry = {
  dialog: boolean;
  scrollX: number;
  scrollY: number;
  header: BackgroundRect | null;
  sidebar: BackgroundRect | null;
  layout: BackgroundRect | null;
  anchor: BackgroundRect | null;
};

type GalleryBackgroundGeometry = {
  dialog: boolean;
  scrollY: number;
  anchorTop: number | null;
};

const backgroundRectKeys = ['header', 'sidebar', 'layout', 'anchor'] as const;

function maximumBackgroundGeometryDelta(
  frames: readonly ModalBackgroundGeometry[],
  baseline: ModalBackgroundGeometry,
): number {
  return Math.max(0, ...frames.flatMap((frame) => backgroundRectKeys.flatMap((key) => {
    const current = frame[key];
    const initial = baseline[key];
    if (!current || !initial) return [Number.POSITIVE_INFINITY];
    return [
      Math.abs(current.x - initial.x),
      Math.abs(current.y - initial.y),
      Math.abs(current.width - initial.width),
    ];
  })));
}

function maximumBackgroundScrollDelta(
  frames: readonly ModalBackgroundGeometry[],
  baseline: ModalBackgroundGeometry,
): number {
  return Math.max(0, ...frames.flatMap((frame) => [
    Math.abs(frame.scrollX - baseline.scrollX),
    Math.abs(frame.scrollY - baseline.scrollY),
  ]));
}

// Hover intent prefetches the loading shell only in a production build; a
// development server never prefetches.
test('gallery loading stays viewport-aligned without replaying the previous scroll position', {
  tag: '@production-artifact',
}, async ({
  page,
}) => {
  let navigationStarted = false;
  let releaseNavigation!: () => void;
  const navigationHeld = new Promise<void>((resolve) => { releaseNavigation = resolve; });
  let heldNavigations = 0;
  await page.route((url) => (
    url.pathname === defaultGalleryPath && url.searchParams.has('_rsc')
  ), async (route) => {
    if (route.request().headers()['x-vinext-rsc-render-mode'] === 'prefetch-loading-shell') {
      await route.continue();
    } else if (!navigationStarted) {
      await route.abort();
    } else {
      heldNavigations += 1;
      await navigationHeld;
      await route.continue();
    }
  });

  await page.setViewportSize({ width: 2_048, height: 1_100 });
  await page.goto('/changelog');
  await expect(page.getByRole('main').getByRole('link')
    .and(page.locator('[href*="/characters/"]')).first()).toBeVisible();
  // The existing session-loading control becomes enabled after this header hydrates.
  await expect(page.getByRole('banner')
    .getByRole('button', { name: /^Notifications(?:, \d+ unread)?$/u })).toBeEnabled();

  await page.evaluate(() => {
    window.scrollTo({ top: 3_000, behavior: 'instant' });
  });
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(1_000);

  const mainNavigation = await openMainNavigation(page);
  const gallery = mainNavigation.getByRole('link').and(page.locator(`[href="${defaultGalleryPath}"]`));
  const shellResponse = page.waitForResponse((response) => {
    const url = new URL(response.url());
    return url.pathname === defaultGalleryPath
      && response.request().headers()['x-vinext-rsc-render-mode'] === 'prefetch-loading-shell';
  });
  await gallery.hover();
  expect(await (await shellResponse).finished()).toBeNull();
  navigationStarted = true;
  try {
    await gallery.click({ noWaitAfter: true });
    await expect.poll(() => heldNavigations).toBeGreaterThan(0);
    const loadingFilter = page.locator('.c-filter-panel--loading');
    await expect(loadingFilter).toBeVisible();

    const filterGeometry = await loadingFilter.evaluate((filter) => {
      const rect = filter.getBoundingClientRect();
      const style = getComputedStyle(filter);
      return {
        left: rect.left,
        top: rect.top,
        viewportBottom: window.innerHeight - rect.bottom,
        expectedLeft: Number.parseFloat(style.left),
        expectedTop: Number.parseFloat(style.top),
        expectedBottom: Number.parseFloat(style.bottom),
      };
    });
    expect(Math.abs(filterGeometry.left - filterGeometry.expectedLeft)).toBeLessThanOrEqual(1);
    expect(Math.abs(filterGeometry.top - filterGeometry.expectedTop)).toBeLessThanOrEqual(1);
    expect(
      Math.abs(filterGeometry.viewportBottom - filterGeometry.expectedBottom),
    ).toBeLessThanOrEqual(1);

    const transitionFrames = await page.evaluate(async () => {
      const frames: Array<{ loadingTop: number | null; scrollY: number }> = [];
      const captureFrame = () => {
        const loading = document.querySelector<HTMLElement>('.c-gallery-loading');
        frames.push({
          loadingTop: loading?.getBoundingClientRect().top ?? null,
          scrollY: window.scrollY,
        });
      };

      captureFrame();
      for (let frame = 0; frame < 12; frame += 1) {
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
        captureFrame();
      }
      return frames;
    });
    expect(Math.max(...transitionFrames.map(({ scrollY }) => Math.abs(scrollY)))).toBeLessThanOrEqual(1);
    expect(Math.max(
      0,
      ...transitionFrames
        .map(({ loadingTop }) => loadingTop)
        .filter((loadingTop): loadingTop is number => loadingTop !== null)
        .map(Math.abs),
    )).toBeLessThanOrEqual(1);

  } finally {
    releaseNavigation();
  }

  await page.waitForURL((url) => url.pathname === defaultGalleryPath);
  await expect(page.getByRole('article').first()).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);

  await waitForSettledPage(page);
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
});

test('reopening the same route modal reuses its RSC payload', async ({ page }) => {
  await page.setViewportSize({ width: 1_280, height: 720 });
  let targetRscPath: string | null = null;
  let repeatedTargetRequests = 0;
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (
      targetRscPath
      && url.pathname === targetRscPath
      && url.searchParams.has('_rsc')
    ) {
      repeatedTargetRequests += 1;
    }
  });

  await page.goto('/v53');
  const characterLink = page.getByRole('link').and(page.locator('[href^="/v53/characters/"]')).first();
  await expect(characterLink).toBeVisible();
  const characterPath = await characterLink.getAttribute('href');
  if (!characterPath) throw new Error('Gallery character link is missing its route');
  await characterLink.evaluate((link) => {
    (link as HTMLAnchorElement).click();
  });
  const dialog = page.getByRole('dialog').and(page.locator('[aria-modal="true"]'));
  await expect(page).toHaveURL(characterPath);
  await expect(dialog).toBeVisible();
  await expect(dialog).not.toHaveAttribute('aria-busy', 'true');

  const displayPath = new URL(page.url()).pathname;
  targetRscPath = `/modal${displayPath}`;
  await page.keyboard.press('Escape');
  await expect(page).toHaveURL(/\/v53$/u);
  await expect(dialog).toHaveCount(0);

  const reopeningLink = page.getByRole('link').and(page.locator(`[href="${characterPath}"]`));
  await expect(reopeningLink).toBeVisible();
  await reopeningLink.evaluate((link) => {
    (link as HTMLAnchorElement).click();
  });

  await expect(page).toHaveURL(characterPath);
  await expect(dialog).toBeVisible();
  await expect(dialog).not.toHaveAttribute('aria-busy', 'true');
  await waitForSettledPage(page);
  expect(repeatedTargetRequests).toBe(0);
});

test('closing a Gallery route modal preserves the visible character position', async ({ browser }, testInfo) => {
  const context = await browser.newContext({
    baseURL: testInfo.project.use.baseURL,
    deviceScaleFactor: 1,
    hasTouch: false,
    isMobile: false,
    viewport: { width: 390, height: 844 },
  });
  const page = await context.newPage();
  await page.goto('/v53');
  await expect(page.getByRole('link').and(page.locator('[href^="/v53/characters/"]')).first()).toBeVisible();
  // SSR links appear before the entrance finishes measuring the virtual grid.
  await expect(page.getByRole('progressbar', { name: 'Loading Daoyuan WIKI', exact: true })).toBeHidden();
  await page.evaluate(() => {
    document.documentElement.style.scrollBehavior = 'auto';
    window.scrollTo({ top: 5_000, left: 0, behavior: 'instant' });
    document.documentElement.style.scrollBehavior = '';
  });
  // The site entrance keeps raising cards for about two seconds after the
  // preloader hides, and rows mounted by the scroll join it. A card still
  // rising would read as drift, so the baseline waits for it to finish.
  await waitForSettledPage(page);

  let anchorHref: string | null = null;
  await expect.poll(async () => {
    anchorHref = await page.evaluate(() => {
      const anchor = Array.from(document.querySelectorAll<HTMLAnchorElement>(
        'a[href^="/v53/characters/"]',
      )).find((link) => {
        const rect = link.getBoundingClientRect();
        return rect.top >= 100 && rect.bottom <= window.innerHeight - 100;
      });
      return anchor?.getAttribute('href') ?? null;
    });
    return anchorHref;
  }).not.toBeNull();
  await page.evaluate((href) => {
    const anchor = Array.from(document.querySelectorAll<HTMLAnchorElement>(
      'a[href^="/v53/characters/"]',
    )).find((link) => link.getAttribute('href') === href);
    if (!anchor) throw new Error('Selected Gallery character disappeared');
    anchor.click();
  }, anchorHref);

  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page.getByRole('dialog')).not.toHaveAttribute('aria-busy', 'true');

  const closing = await page.evaluate(async (href) => {
    const capture = (): GalleryBackgroundGeometry => ({
      dialog: document.querySelector('[role="dialog"]') !== null,
      scrollY: window.scrollY,
      anchorTop: Array.from(document.querySelectorAll('article a[href]'))
        .find((link) => link.getAttribute('href') === href)?.closest('article')?.getBoundingClientRect().top ?? null,
    });

    const baseline = capture();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    const frames: GalleryBackgroundGeometry[] = [];
    let closedFrameCount = 0;

    for (let index = 0; index < 180; index += 1) {
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      const frame = capture();
      frames.push(frame);
      closedFrameCount = frame.dialog ? 0 : closedFrameCount + 1;
      if (closedFrameCount >= 12) break;
    }

    return { baseline, frames };
  }, anchorHref);

  const finalUrl = page.url();
  await context.close();
  expect(closing.baseline.anchorTop).not.toBeNull();
  expect(closing.frames.at(-1)?.dialog).toBe(false);
  expect(Math.max(...closing.frames.map((frame) => (
    Math.abs(frame.scrollY - closing.baseline.scrollY)
  )))).toBe(0);
  expect(Math.max(...closing.frames.map((frame) => (
    frame.anchorTop === null || closing.baseline.anchorTop === null
      ? Number.POSITIVE_INFINITY
      : Math.abs(frame.anchorTop - closing.baseline.anchorTop)
  )))).toBeLessThanOrEqual(0.5);
  expect(finalUrl).toMatch(/\/v53$/u);
});

test('first Gallery modal load uses one stable optimistic surface', async ({ page }) => {
  let releaseTargetResponse = () => {};
  const targetResponseGate = new Promise<void>((resolve) => {
    releaseTargetResponse = resolve;
  });
  let targetRequestStarted = false;

  await page.route('**/v52/characters/**', async (route) => {
    const url = new URL(route.request().url());
    if (!url.searchParams.has('_rsc')) {
      await route.continue();
      return;
    }

    targetRequestStarted = true;
    await targetResponseGate;
    await route.continue();
  });

  await page.setViewportSize({ width: 1_280, height: 720 });
  await page.goto('/v52');
  const characterLink = page.getByRole('link').and(page.locator('[href^="/v52/characters/"]')).first();
  await expect(characterLink).toBeVisible();

  const firstPaint = await characterLink.evaluate(async (link) => {
    (link as HTMLAnchorElement).click();
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

    const backdrop = document.querySelector<HTMLElement>('.l-modal-backdrop');
    return {
      backdropCount: document.querySelectorAll('.l-modal-backdrop').length,
      backdropOpacity: backdrop ? Number.parseFloat(getComputedStyle(backdrop).opacity) : 0,
      loadingCount: document.querySelectorAll('[role="dialog"][aria-busy="true"]').length,
    };
  });

  try {
    expect(firstPaint).toEqual({
      backdropCount: 1,
      backdropOpacity: 1,
      loadingCount: 1,
    });
    await expect.poll(() => targetRequestStarted).toBe(true);
    // The held response keeps the optimistic surface; nothing else may replace it meanwhile.
    await waitForSettledPage(page);
    await expect(page.locator('.l-modal-backdrop')).toHaveCount(1);
    await expect(page.getByRole('dialog')).toHaveCount(1);
    await expect(page.getByRole('dialog')).toHaveAttribute('aria-busy', 'true');
  } finally {
    releaseTargetResponse();
  }

  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page.getByRole('dialog')).not.toHaveAttribute('aria-busy', 'true');
  await expect(page.locator('.l-modal-backdrop')).toHaveCount(1);
});

test('route modal preserves changelog background geometry and sticky chrome', async ({ page }) => {
  await page.setViewportSize({ width: 1_280, height: 720 });
  await page.goto('/changelog');
  await expect(page.locator('.c-changelog__virtual-row').first()).toBeAttached();

  const opening = await page.evaluate(async () => {
    await document.fonts.ready;
    document.documentElement.style.scrollBehavior = 'auto';
    window.scrollTo({ top: 1_600, left: 0, behavior: 'instant' });
    document.documentElement.style.scrollBehavior = '';
    // Let ResizeObserver settle the newly mounted virtual rows before taking a baseline.
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

    const anchor = Array.from(document.querySelectorAll<HTMLAnchorElement>('main a[href*="/characters/"]'))
      .find((link) => {
        const rect = link.getBoundingClientRect();
        return rect.bottom > 110
          && rect.top < window.innerHeight - 20
          && rect.width > 0
          && rect.height > 0;
      });
    if (!anchor) throw new Error('No visible changelog modal link found');
    anchor.dataset.modalBackgroundAnchor = '';

    const capture = (): ModalBackgroundGeometry => {
      const rect = (selector: string): BackgroundRect | null => {
        const bounds = document.querySelector(selector)?.getBoundingClientRect();
        return bounds ? { x: bounds.x, y: bounds.y, width: bounds.width } : null;
      };
      return {
        dialog: document.querySelector('[role="dialog"]') !== null,
        scrollX: window.scrollX,
        scrollY: window.scrollY,
        header: rect('.c-header'),
        sidebar: rect('.c-changelog__sidebar'),
        layout: rect('.c-changelog__layout'),
        anchor: rect('[data-modal-background-anchor]'),
      };
    };

    const baseline = capture();
    anchor.click();

    const frames: ModalBackgroundGeometry[] = [];
    let modalFrameCount = 0;
    for (let index = 0; index < 180; index += 1) {
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      const frame = capture();
      frames.push(frame);
      modalFrameCount = frame.dialog ? modalFrameCount + 1 : 0;
      if (modalFrameCount >= 12) break;
    }

    return { baseline, frames };
  });

  expect(opening.frames.at(-1)?.dialog).toBe(true);
  expect(maximumBackgroundScrollDelta(opening.frames, opening.baseline)).toBe(0);
  expect(maximumBackgroundGeometryDelta(opening.frames, opening.baseline)).toBeLessThanOrEqual(0.5);

  await expect(page.getByRole('dialog')).not.toHaveAttribute('aria-busy', 'true');
  const closingFrames = await page.evaluate(async () => {
    const capture = (): ModalBackgroundGeometry => {
      const rect = (selector: string): BackgroundRect | null => {
        const bounds = document.querySelector(selector)?.getBoundingClientRect();
        return bounds ? { x: bounds.x, y: bounds.y, width: bounds.width } : null;
      };
      return {
        dialog: document.querySelector('[role="dialog"]') !== null,
        scrollX: window.scrollX,
        scrollY: window.scrollY,
        header: rect('.c-header'),
        sidebar: rect('.c-changelog__sidebar'),
        layout: rect('.c-changelog__layout'),
        anchor: rect('[data-modal-background-anchor]'),
      };
    };

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    const frames: ModalBackgroundGeometry[] = [];
    let closedFrameCount = 0;
    for (let index = 0; index < 180; index += 1) {
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      const frame = capture();
      frames.push(frame);
      closedFrameCount = frame.dialog ? 0 : closedFrameCount + 1;
      if (closedFrameCount >= 12) break;
    }
    return frames;
  });

  expect(closingFrames.at(-1)?.dialog).toBe(false);
  expect(maximumBackgroundScrollDelta(closingFrames, opening.baseline)).toBe(0);
  expect(maximumBackgroundGeometryDelta(closingFrames, opening.baseline)).toBeLessThanOrEqual(0.5);
  await expect(page).toHaveURL(/\/changelog$/u);
});

test('opening and closing a route modal does not leak the gallery scroll into changelog', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1_280, height: 720 });
  await page.goto('/v53');
  await expect(page.getByRole('link').and(page.locator('[href^="/v53/characters/"]')).first()).toBeVisible();

  await page.evaluate(async () => {
    document.documentElement.style.scrollBehavior = 'auto';
    let anchor: HTMLAnchorElement | undefined;
    for (const offset of [3_000, 4_000, 5_000, 6_000]) {
      window.scrollTo({ top: offset, left: 0, behavior: 'instant' });
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      anchor = Array.from(document.querySelectorAll<HTMLAnchorElement>(
        'a[href^="/v53/characters/"]',
      )).find((link) => {
        const rect = link.getBoundingClientRect();
        return rect.bottom > 200 && rect.top < window.innerHeight - 100;
      });
      if (anchor) break;
    }
    document.documentElement.style.scrollBehavior = '';
    if (!anchor) throw new Error('No rendered virtual Gallery row found in viewport');
    anchor.click();
  });
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page.getByRole('dialog')).not.toHaveAttribute('aria-busy', 'true');

  // Closing the modal restores the background history entry and its scroll position.
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page).toHaveURL(/\/v53$/u);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(1_000);

  // Changelog push truncates the modal forward entry without growing history.length.
  // The Navigation API still identifies a new entry, which resets scroll to the top.
  const mainNavigation = await openMainNavigation(page);
  await mainNavigation.getByRole('link').and(page.locator('[href="/changelog"]')).click();
  await expect(page).toHaveURL(/\/changelog$/u);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
  await waitForSettledPage(page);
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
});

test('sidebar reflow preserves the reading position and navigation', async ({ page }) => {
  await page.setViewportSize({ width: 1730, height: 855 });
  await page.goto('/v54');
  const sidebar = page.getByRole('region').filter({ has: page.getByRole('radio') });
  await expect(sidebar).toBeVisible();
  await page.getByRole('searchbox').focus();
  await page.evaluate(() => window.scrollTo({ top: 2000, behavior: 'instant' }));
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(1000);
  const initialY = await page.evaluate(() => window.scrollY);

  for (let index = 0; index < 4; index += 1) {
    const closing = index % 2 === 0;
    const toggle = page.getByRole('button').and(page.locator('[aria-controls="gallery-filter-panel"]'));
    await toggle.click();
    if (closing) await expect(sidebar).toBeHidden();
    else await expect(sidebar).toBeVisible();
    // Wait for the real browser animations, including virtualized row reflow.
    await page.evaluate(async () => {
      await Promise.allSettled(document.getAnimations().map((animation) => animation.finished));
    });
    expect(Math.abs(await page.evaluate(() => window.scrollY) - initialY)).toBeLessThan(2);
    const search = page.getByRole('searchbox');
    await expect(search).toBeInViewport();
  }
});
