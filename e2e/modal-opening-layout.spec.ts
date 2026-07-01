import { expect, test, type Locator } from '@playwright/test';

type ModalMetrics = {
  modalHeight: number;
  mediaHeight: number;
  mediaAspect: string;
  imageAspect: string;
  imageHeightRatio: string;
};

async function readModalMetrics(dialog: Locator): Promise<ModalMetrics> {
  return dialog.evaluate((element) => {
    const modal = element as HTMLElement;
    const media = modal.querySelector<HTMLElement>('.c-character-modal__media');
    if (!media) throw new Error('Missing modal media element');

    const modalRect = modal.getBoundingClientRect();
    const mediaRect = media.getBoundingClientRect();
    const styles = getComputedStyle(modal);

    return {
      modalHeight: modalRect.height,
      mediaHeight: mediaRect.height,
      mediaAspect: styles.getPropertyValue('--modal-media-aspect').trim(),
      imageAspect: styles.getPropertyValue('--modal-image-aspect').trim(),
      imageHeightRatio: styles.getPropertyValue('--modal-image-height-ratio').trim(),
    };
  });
}

function expectNearEqual(actual: number, expected: number) {
  expect(Math.abs(actual - expected)).toBeLessThanOrEqual(1);
}

test('optimistic modal shell preserves real modal media height on mobile', async ({ page }) => {
  let delayedModalRoute = false;
  await page.route('**/v51/modal/v51/characters/**', async (route) => {
    if (!delayedModalRoute) {
      delayedModalRoute = true;
      await new Promise((resolve) => setTimeout(resolve, 700));
    }

    await route.continue();
  });

  await page.goto('/v51');
  await expect(page.getByRole('heading', { name: '《道渊》人物小全' })).toBeVisible();

  await page.getByRole('searchbox', { name: '搜索人物' }).fill('小翠');
  const card = page.getByTestId('character-card-小翠');
  await expect(card).toBeVisible();

  await card.getByRole('link', { name: '查看 小翠 详情' }).click();

  const loadingDialog = page.locator('.c-character-modal--loading');
  await expect(loadingDialog).toBeVisible();
  const loadingMetrics = await readModalMetrics(loadingDialog);

  expect(loadingMetrics).toMatchObject({
    mediaAspect: '0.75',
    imageAspect: '0.75',
    imageHeightRatio: '1.333',
  });

  const realDialog = page.getByRole('dialog', { name: '小翠' });
  await expect(realDialog).toBeVisible();
  const realMetrics = await readModalMetrics(realDialog);

  expect(realMetrics).toMatchObject({
    mediaAspect: loadingMetrics.mediaAspect,
    imageAspect: loadingMetrics.imageAspect,
    imageHeightRatio: loadingMetrics.imageHeightRatio,
  });
  expectNearEqual(realMetrics.modalHeight, loadingMetrics.modalHeight);
  expectNearEqual(realMetrics.mediaHeight, loadingMetrics.mediaHeight);
});
