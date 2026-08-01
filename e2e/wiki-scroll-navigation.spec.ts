import { expect, test } from '@playwright/test';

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

test('gallery loading does not replay the previous route scroll position', async ({ page }) => {
  await page.setViewportSize({ width: 1_280, height: 720 });
  await page.goto('/changelog');
  await expect(page.getByRole('main', { name: '更新日志' })).toBeVisible();
  await expect(page.locator('.c-changelog__virtual-row').first()).toBeAttached();

  await page.evaluate(() => {
    window.scrollTo({ top: 3_000, behavior: 'instant' });
  });
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(1_000);

  const mainNavigation = page.getByRole('navigation', { name: 'Main' });
  await mainNavigation.getByRole('link', { name: '人物列表' }).evaluate((link) => {
    (link as HTMLAnchorElement).click();
  });
  await page.waitForURL(/\/v53$/u);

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

  await expect(page.getByRole('heading', { name: '《道渊》人物小全' })).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);

  await page.waitForTimeout(500);
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
});

test('route modal preserves changelog background geometry and sticky chrome', async ({ page }) => {
  await page.setViewportSize({ width: 1_280, height: 720 });
  await page.goto('/changelog');
  await expect(page.locator('.c-changelog__virtual-row').first()).toBeAttached();

  const opening = await page.evaluate(async () => {
    document.documentElement.style.scrollBehavior = 'auto';
    window.scrollTo({ top: 1_600, left: 0, behavior: 'instant' });
    document.documentElement.style.scrollBehavior = '';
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
