import { expect, test, type Locator } from '@playwright/test';

type ModalMetrics = {
  modalTop: number;
  modalBottom: number;
  modalHeight: number;
  mediaTop: number;
  mediaHeight: number;
  contentTop: number;
  contentHeight: number;
  summaryHeight: number;
  gridHeight: number;
  bottomGap: number;
  contentBottomGap: number;
  rowHeights: number[];
  rowWidths: number[];
};

async function readModalMetrics(dialog: Locator): Promise<ModalMetrics> {
  return dialog.evaluate((element) => {
    const modal = element as HTMLElement;
    const media = modal.querySelector<HTMLElement>('.c-character-modal__media');
    const content = modal.querySelector<HTMLElement>('.c-character-modal__content');
    const summary = modal.querySelector<HTMLElement>('.c-character-modal__summary');
    // The facts panel and its skeleton share one layout; the skeleton is aria-hidden.
    const grid = modal.querySelector<HTMLElement>('.c-facts');
    if (!media) throw new Error('Missing modal media element');
    if (!content) throw new Error('Missing modal content element');
    if (!summary) throw new Error('Missing modal summary element');
    if (!grid) throw new Error('Missing modal facts element');

    const modalRect = modal.getBoundingClientRect();
    const mediaRect = media.getBoundingClientRect();
    const contentRect = content.getBoundingClientRect();
    const summaryRect = summary.getBoundingClientRect();
    const gridRect = grid.getBoundingClientRect();
    const rows = Array.from(grid.querySelectorAll<HTMLElement>(':scope > div')).map((row) => {
      const rect = row.getBoundingClientRect();
      return {
        height: rect.height,
        width: rect.width,
      };
    });

    return {
      modalTop: modalRect.top,
      modalBottom: modalRect.bottom,
      modalHeight: modalRect.height,
      mediaTop: mediaRect.top,
      mediaHeight: mediaRect.height,
      contentTop: contentRect.top,
      contentHeight: contentRect.height,
      summaryHeight: summaryRect.height,
      gridHeight: gridRect.height,
      bottomGap: modalRect.bottom - gridRect.bottom,
      contentBottomGap: contentRect.bottom - gridRect.bottom,
      rowHeights: rows.map((row) => row.height),
      rowWidths: rows.map((row) => row.width),
    };
  });
}

function expectNearEqual(actual: number, expected: number, label: string) {
  expect(Math.abs(actual - expected), `${label}: real ${actual}, optimistic ${expected}`).toBeLessThanOrEqual(1);
}

function expectMetricParity(realMetrics: ModalMetrics, loadingMetrics: ModalMetrics) {
  expect(realMetrics.rowHeights).toHaveLength(loadingMetrics.rowHeights.length);
  expect(realMetrics.rowWidths).toHaveLength(loadingMetrics.rowWidths.length);

  for (const [index, rowHeight] of realMetrics.rowHeights.entries()) {
    expectNearEqual(rowHeight, loadingMetrics.rowHeights[index] ?? Number.NaN, `facts row ${index} height`);
  }

  for (const [index, rowWidth] of realMetrics.rowWidths.entries()) {
    expectNearEqual(rowWidth, loadingMetrics.rowWidths[index] ?? Number.NaN, `facts row ${index} width`);
  }

  expectNearEqual(realMetrics.modalTop, loadingMetrics.modalTop, 'modalTop');
  expectNearEqual(realMetrics.modalBottom, loadingMetrics.modalBottom, 'modalBottom');
  expectNearEqual(realMetrics.modalHeight, loadingMetrics.modalHeight, 'modalHeight');
  expectNearEqual(realMetrics.mediaTop, loadingMetrics.mediaTop, 'mediaTop');
  expectNearEqual(realMetrics.mediaHeight, loadingMetrics.mediaHeight, 'mediaHeight');
  expectNearEqual(realMetrics.contentTop, loadingMetrics.contentTop, 'contentTop');
  expectNearEqual(realMetrics.contentHeight, loadingMetrics.contentHeight, 'contentHeight');
  expectNearEqual(realMetrics.summaryHeight, loadingMetrics.summaryHeight, 'summaryHeight');
  expectNearEqual(realMetrics.gridHeight, loadingMetrics.gridHeight, 'gridHeight');
  expectNearEqual(realMetrics.bottomGap, loadingMetrics.bottomGap, 'bottomGap');
  expectNearEqual(realMetrics.contentBottomGap, loadingMetrics.contentBottomGap, 'contentBottomGap');
}

// A phone, and an upright tablet just inside the desktop layout, whose title row wraps its chips under the name.
for (const { device, viewport } of [
  { device: 'mobile', viewport: { width: 414, height: 896 } },
  { device: 'an upright tablet', viewport: { width: 800, height: 1280 } },
]) test(`optimistic modal shell preserves real modal frame and summary metrics on ${device}`, async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize(viewport);

  const targetName = '龙傲飞';
  const targetPath = `/v51/characters/${encodeURIComponent(targetName)}`;
  let releaseTargetResponse!: () => void;
  const targetResponseGate = new Promise<void>((resolve) => {
    releaseTargetResponse = resolve;
  });
  let targetRequestStarted = false;
  // The modal's RSC travels on the `/modal/**` transport; the address bar keeps the canonical path.
  await page.route((url) => (
    decodeURIComponent(url.pathname) === `/modal/v51/characters/${targetName}`
    && url.searchParams.has('_rsc')
  ), async (route) => {
    targetRequestStarted = true;
    await targetResponseGate;
    await route.continue();
  });

  await page.goto(`/v51?q=${encodeURIComponent(targetName)}`);

  const dialog = page.getByRole('dialog').and(page.locator('[aria-modal="true"]'));
  let loadingMetrics: ModalMetrics;
  try {
    await page.getByRole('link').and(page.locator(`[href="${targetPath}"]`)).click();
    await expect.poll(() => targetRequestStarted).toBe(true);
    await expect(dialog).toBeVisible();
    await expect(dialog).toHaveAttribute('aria-busy', 'true');
    loadingMetrics = await readModalMetrics(dialog);
  } finally {
    releaseTargetResponse();
  }

  await expect(page).toHaveURL(targetPath);
  await expect(dialog).not.toHaveAttribute('aria-busy', 'true');
  const realMetrics = await readModalMetrics(dialog);

  expectMetricParity(realMetrics, loadingMetrics);
});
