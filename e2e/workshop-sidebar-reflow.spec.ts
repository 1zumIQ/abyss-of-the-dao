import { expect, test } from '@playwright/test';

type CardRect = { key: string; x: number; y: number; width: number; height: number };
type ReflowCapture = { captured: CardRect[]; settled: CardRect[]; error?: string; done: boolean };

declare global {
  interface Window {
    workshopReflows: ReflowCapture[];
  }
}

test.use({
  baseURL: process.env.PLAYWRIGHT_BASE_URL ?? 'http://127.0.0.1:3001',
  isMobile: false,
  hasTouch: false,
});

test('workshop sidebar snapshots contain the final masonry layout in both directions', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.addInitScript(() => {
    window.workshopReflows = [];
    const start = document.startViewTransition.bind(document);
    const cards = (): CardRect[] => Array.from(
      document.querySelectorAll('section[aria-label="公开内容"] article'),
      (card) => {
        const { x, y, width, height } = card.getBoundingClientRect();
        return { key: card.querySelector('h2 a')?.getAttribute('href') ?? '', x, y, width, height };
      },
    );
    document.startViewTransition = (update) => {
      const capture: ReflowCapture = { captured: [], settled: [], done: false };
      window.workshopReflows.push(capture);
      const transition = start(async () => {
        if (typeof update === 'function') await update();
        else await update?.update?.();
        capture.captured = cards();
      });
      void transition.ready.catch((error: unknown) => { capture.error = String(error); });
      void transition.finished.then(() => {
        capture.settled = cards();
        capture.done = true;
      });
      return transition;
    };
  });
  await page.goto('/workshop');
  const content = page.getByRole('region', { name: '公开内容', exact: true });
  await expect(content.getByRole('article').first()).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: '正在加载公开目录' })).toHaveCount(0);
  const toggle = page.getByRole('button', { name: '切换目录侧栏' });
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  const topbarPosition = await toggle.boundingBox();

  for (let index = 0; index < 4; index += 1) {
    if (index === 1) {
      await toggle.focus();
      await page.evaluate(() => window.scrollTo({
        top: Math.min(1000, Math.max(0, document.documentElement.scrollHeight - innerHeight - 150)),
        behavior: 'instant',
      }));
    }
    const scrollY = await page.evaluate(() => window.scrollY);
    // The server-rendered button can precede hydration on a cold dev server.
    await expect(async () => {
      await toggle.click();
      await expect(toggle).toHaveAttribute('aria-expanded', String(index % 2 !== 0), { timeout: 500 });
    }).toPass();
    await expect.poll(() => page.evaluate(() => window.workshopReflows.at(-1)?.done)).toBe(true);
    const capture = await page.evaluate(() => window.workshopReflows.at(-1)!);
    expect(capture.error).toBeUndefined();
    expect(capture.captured.length).toBeGreaterThan(0);
    // A late ResizeObserver commit must not move cards after the snapshot.
    for (const finalCard of capture.settled) {
      const snapshot = capture.captured.find((card) => card.key === finalCard.key);
      expect(snapshot, `Missing snapshot for ${finalCard.key}`).toBeDefined();
      for (const dimension of ['x', 'y', 'width', 'height'] as const) {
        expect(Math.abs(finalCard[dimension] - snapshot![dimension])).toBeLessThan(1);
      }
    }
    expect(Math.abs(await page.evaluate(() => window.scrollY) - scrollY)).toBeLessThan(1);
    await expect(toggle).toBeInViewport();
    expect(await toggle.boundingBox()).toEqual(topbarPosition);
  }
});
