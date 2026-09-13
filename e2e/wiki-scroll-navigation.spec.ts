import { expect, test, type Page } from '@playwright/test';
import { DEFAULT_VERSION_KEY } from '@daoyuan/catalog/versioning';

const defaultGalleryPath = `/${DEFAULT_VERSION_KEY}`;

async function openMainNavigation(page: Page) {
  await page.mouse.wheel(0, -120);
  const trigger = page.getByRole('button', { name: /^切换栏目/u });
  await expect(trigger).toBeInViewport();
  await trigger.click();
  return page.getByRole('navigation', { name: '道渊 WIKI 主导航' });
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

test('gallery loading stays viewport-aligned without replaying the previous scroll position', async ({
  context,
  page,
}) => {
  let navigationStarted = false;
  await page.route((url) => (
    url.pathname === defaultGalleryPath && url.searchParams.has('_rsc')
  ), async (route) => {
    if (!navigationStarted) {
      await route.abort();
      return;
    }
    await route.continue();
  });

  await page.setViewportSize({ width: 2_048, height: 1_100 });
  await page.goto('/changelog');
  await expect(page.getByRole('main', { name: '更新日志' })).toBeVisible();
  await expect(page.locator('.c-changelog__virtual-row').first()).toBeAttached();

  await page.evaluate(() => {
    window.scrollTo({ top: 3_000, behavior: 'instant' });
  });
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(1_000);

  const mainNavigation = await openMainNavigation(page);
  const cdp = await context.newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.emulateNetworkConditions', {
    offline: false,
    latency: 100,
    downloadThroughput: 48 * 1_024,
    uploadThroughput: 48 * 1_024,
  });
  navigationStarted = true;
  await mainNavigation.getByRole('link', { name: '人物列表', exact: true }).click();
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

  await cdp.send('Network.emulateNetworkConditions', {
    offline: false,
    latency: 0,
    downloadThroughput: -1,
    uploadThroughput: -1,
  });

  await page.waitForURL((url) => url.pathname === defaultGalleryPath);
  await expect(page.getByRole('heading', { name: '《道渊》人物小全' })).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);

  await page.waitForTimeout(500);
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
  const characterLink = page.getByRole('link', { name: /^查看 .+ 详情$/u }).first();
  await expect(characterLink).toBeVisible();
  const characterLinkLabel = await characterLink.getAttribute('aria-label');
  if (!characterLinkLabel) throw new Error('Gallery character link is missing its accessible label');
  await characterLink.evaluate((link) => {
    (link as HTMLAnchorElement).click();
  });
  await expect(page.locator(
    '.c-character-modal[role="dialog"]:not(.c-character-modal--loading)',
  )).toBeVisible();

  const displayPath = new URL(page.url()).pathname;
  targetRscPath = displayPath;
  await page.getByRole('button', { name: '关闭详情' }).click();
  await expect(page).toHaveURL(/\/v53$/u);
  await expect(page.getByRole('dialog')).toHaveCount(0);

  const reopeningLink = page.getByRole('link', {
    name: characterLinkLabel,
    exact: true,
  });
  await expect(reopeningLink).toBeVisible();
  await reopeningLink.evaluate((link) => {
    (link as HTMLAnchorElement).click();
  });

  await expect(page.locator(
    '.c-character-modal[role="dialog"]:not(.c-character-modal--loading)',
  )).toBeVisible();
  await page.waitForTimeout(150);
  expect(repeatedTargetRequests).toBe(0);
});

test('route modal keeps the mounted gallery background through open and close', async ({ page }) => {
  await page.setViewportSize({ width: 1_280, height: 720 });
  await page.goto('/v52');

  const gallery = page.locator('main.l-app-shell');
  const characterLink = page.getByRole('link', { name: /^查看 .+ 详情$/u }).first();
  await expect(characterLink).toBeVisible();
  await gallery.evaluate((main) => {
    main.setAttribute('data-modal-background-anchor', '');
  });

  await characterLink.evaluate((link) => {
    (link as HTMLAnchorElement).click();
  });
  await expect(page.locator(
    '.c-character-modal[role="dialog"]:not(.c-character-modal--loading)',
  )).toBeVisible();
  await expect(page.locator('main[data-modal-background-anchor]')).toBeAttached();

  await page.getByRole('button', { name: '关闭详情' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page).toHaveURL(/\/v52$/u);
  await expect(page.locator('main[data-modal-background-anchor]')).toBeAttached();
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
  await expect(page.getByRole('link', { name: /^查看 .+ 详情$/u }).first()).toBeVisible();

  const anchorLabel = await page.evaluate(async () => {
    document.documentElement.style.scrollBehavior = 'auto';
    window.scrollTo({ top: 5_000, left: 0, behavior: 'instant' });
    document.documentElement.style.scrollBehavior = '';
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

    const anchor = Array.from(document.querySelectorAll<HTMLAnchorElement>(
      'section[aria-label="人物列表"] a[aria-label^="查看 "]',
    )).find((link) => {
      const rect = link.getBoundingClientRect();
      return rect.top >= 100 && rect.bottom <= window.innerHeight - 100;
    });
    if (!anchor) throw new Error('No fully visible Gallery character found');
    const label = anchor.getAttribute('aria-label');
    anchor.click();
    return label;
  });

  await expect(page.locator(
    '.c-character-modal[role="dialog"]:not(.c-character-modal--loading)',
  )).toBeVisible();

  const closing = await page.evaluate(async (label) => {
    const capture = (): GalleryBackgroundGeometry => ({
      dialog: document.querySelector('[role="dialog"]') !== null,
      scrollY: window.scrollY,
      anchorTop: Array.from(document.querySelectorAll('section[aria-label="人物列表"] a[aria-label]'))
        .find((link) => link.getAttribute('aria-label') === label)?.closest('article')?.getBoundingClientRect().top ?? null,
    });

    const baseline = capture();
    document.querySelector<HTMLButtonElement>('button[aria-label="关闭详情"]')?.click();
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
  }, anchorLabel);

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
  const characterLink = page.getByRole('link', { name: /^查看 .+ 详情$/u }).first();
  await expect(characterLink).toBeVisible();

  const firstPaint = await characterLink.evaluate(async (link) => {
    (link as HTMLAnchorElement).click();
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

    const backdrop = document.querySelector<HTMLElement>('.l-modal-backdrop');
    return {
      backdropCount: document.querySelectorAll('.l-modal-backdrop').length,
      backdropOpacity: backdrop ? Number.parseFloat(getComputedStyle(backdrop).opacity) : 0,
      loadingCount: document.querySelectorAll('.c-character-modal--loading').length,
    };
  });

  try {
    expect(firstPaint).toEqual({
      backdropCount: 1,
      backdropOpacity: 1,
      loadingCount: 1,
    });
    await expect.poll(() => targetRequestStarted).toBe(true);
    await page.waitForTimeout(250);
    await expect(page.locator('.l-modal-backdrop')).toHaveCount(1);
    await expect(page.locator('.c-character-modal--loading')).toHaveCount(1);
  } finally {
    releaseTargetResponse();
  }

  await expect(page.locator(
    '.c-character-modal[role="dialog"]:not(.c-character-modal--loading)',
  )).toBeVisible();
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

    const anchor = Array.from(document.querySelectorAll<HTMLAnchorElement>('.c-changelog__content a'))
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

  await expect(page.getByRole('button', { name: '关闭详情' })).toBeVisible();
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

    document.querySelector<HTMLButtonElement>('button[aria-label="关闭详情"]')?.click();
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
  await expect(page.getByRole('link', { name: /^查看 .+ 详情$/u }).first()).toBeVisible();

  await page.evaluate(async () => {
    document.documentElement.style.scrollBehavior = 'auto';
    let anchor: HTMLAnchorElement | undefined;
    for (const offset of [3_000, 4_000, 5_000, 6_000]) {
      window.scrollTo({ top: offset, left: 0, behavior: 'instant' });
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      anchor = Array.from(document.querySelectorAll<HTMLAnchorElement>(
        '.c-character-card__open-btn',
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
  await expect(page.locator(
    '.c-character-modal[role="dialog"]:not(.c-character-modal--loading)',
  )).toBeVisible();

  // 关闭 modal:回退恢复背景页,滚动位置保持
  await page.getByRole('button', { name: '关闭详情' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page).toHaveURL(/\/v53$/u);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(1_000);

  // 切换到 changelog:该 push 截断 modal 的 forward 条目,history.length 持平,
  // 但 Navigation API 能识别新条目 → 必须滚回顶部
  const mainNavigation = await openMainNavigation(page);
  await mainNavigation.getByRole('link', { name: '更新日志', exact: true }).click();
  await expect(page.getByRole('main', { name: '更新日志' })).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
});

test('sidebar reflow preserves the reading position and navigation', async ({ page }) => {
  await page.setViewportSize({ width: 1730, height: 855 });
  await page.goto('/v54');
  const sidebar = page.getByRole('region', { name: '人物筛选', exact: true });
  await expect(sidebar).toBeVisible();
  await page.getByRole('searchbox', { name: '搜索人物', exact: true }).focus();
  await page.evaluate(() => window.scrollTo({ top: 2000, behavior: 'instant' }));
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(1000);
  const initialY = await page.evaluate(() => window.scrollY);

  for (let index = 0; index < 4; index += 1) {
    const closing = index % 2 === 0;
    const toggle = page.getByRole('button', { name: closing ? '收起人物筛选栏' : '展开人物筛选栏' });
    await toggle.click();
    if (closing) await expect(sidebar).toBeHidden();
    else await expect(sidebar).toBeVisible();
    // Wait for the real browser animations, including virtualized row reflow.
    await page.evaluate(async () => {
      await Promise.allSettled(document.getAnimations().map((animation) => animation.finished));
    });
    expect(Math.abs(await page.evaluate(() => window.scrollY) - initialY)).toBeLessThan(2);
    const search = page.getByRole('searchbox', { name: '搜索人物', exact: true });
    await expect(search).toBeInViewport();
  }
});
