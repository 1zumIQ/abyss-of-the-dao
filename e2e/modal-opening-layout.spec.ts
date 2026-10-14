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
    const grid = modal.querySelector<HTMLElement>('.c-info-grid');
    if (!media) throw new Error('Missing modal media element');
    if (!content) throw new Error('Missing modal content element');
    if (!summary) throw new Error('Missing modal summary element');
    if (!grid) throw new Error('Missing modal info grid element');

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

function expectNearEqual(actual: number, expected: number) {
  expect(Math.abs(actual - expected)).toBeLessThanOrEqual(1);
}

function expectMetricParity(realMetrics: ModalMetrics, loadingMetrics: ModalMetrics) {
  expect(realMetrics.rowHeights).toHaveLength(loadingMetrics.rowHeights.length);
  expect(realMetrics.rowWidths).toHaveLength(loadingMetrics.rowWidths.length);

  for (const [index, rowHeight] of realMetrics.rowHeights.entries()) {
    expectNearEqual(rowHeight, loadingMetrics.rowHeights[index] ?? Number.NaN);
  }

  for (const [index, rowWidth] of realMetrics.rowWidths.entries()) {
    expectNearEqual(rowWidth, loadingMetrics.rowWidths[index] ?? Number.NaN);
  }

  expectNearEqual(realMetrics.modalTop, loadingMetrics.modalTop);
  expectNearEqual(realMetrics.modalBottom, loadingMetrics.modalBottom);
  expectNearEqual(realMetrics.modalHeight, loadingMetrics.modalHeight);
  expectNearEqual(realMetrics.mediaTop, loadingMetrics.mediaTop);
  expectNearEqual(realMetrics.mediaHeight, loadingMetrics.mediaHeight);
  expectNearEqual(realMetrics.contentTop, loadingMetrics.contentTop);
  expectNearEqual(realMetrics.contentHeight, loadingMetrics.contentHeight);
  expectNearEqual(realMetrics.summaryHeight, loadingMetrics.summaryHeight);
  expectNearEqual(realMetrics.gridHeight, loadingMetrics.gridHeight);
  expectNearEqual(realMetrics.bottomGap, loadingMetrics.bottomGap);
  expectNearEqual(realMetrics.contentBottomGap, loadingMetrics.contentBottomGap);
}

test('optimistic modal shell preserves real modal frame and summary metrics on mobile', async ({ page }) => {
  await page.setViewportSize({ width: 414, height: 896 });

  let delayedModalRoute = false;
  await page.route('**/modal/v51/characters/**', async (route) => {
    if (!delayedModalRoute) {
      delayedModalRoute = true;
      await new Promise((resolve) => setTimeout(resolve, 700));
    }

    await route.continue();
  });

  await page.goto('/v51');
  await expect(page.getByRole('heading', { name: 'Daoyuan character catalog' })).toBeVisible();

  const targetName = '龙傲飞';
  await page.getByRole('button', { name: "Search characters" }).click();
  await page.getByRole('searchbox', { name: "Search characters" }).fill(targetName);
  await page.waitForURL(`**/v51?q=${encodeURIComponent(targetName)}`);
  const card = page.getByRole('article').filter({ has: page.getByRole('heading', { name: targetName, exact: true }) });
  await expect(card).toBeVisible();

  await card.getByRole('link', { name: `View ${targetName} details` }).click();

  const loadingDialog = page.locator('.c-character-modal--loading');
  await expect(loadingDialog).toBeVisible();
  const loadingMetrics = await readModalMetrics(loadingDialog);

  const realDialog = page.locator('.c-character-modal:not(.c-character-modal--loading)');
  await expect(realDialog).toBeVisible();
  const realMetrics = await readModalMetrics(realDialog);

  expectMetricParity(realMetrics, loadingMetrics);
});
