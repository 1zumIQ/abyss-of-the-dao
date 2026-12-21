import { expect, test, type Page } from '@playwright/test';

import { startReadmeLayoutFixture } from './fixtures/readme-layout/server';

let fixture: Awaited<ReturnType<typeof startReadmeLayoutFixture>>;
test.beforeAll(async () => { fixture = await startReadmeLayoutFixture(); });
test.afterAll(async () => { await fixture.close(); });

const previewLabel = 'Safe README preview';

async function renderPreview(page: Page, split: boolean, long = false) {
  await page.goto(`${fixture.origin}/?${split ? 'split&' : ''}${long ? 'long' : ''}`);
  await expect(page.getByLabel(previewLabel, { exact: true })).toBeVisible();
}

// On desktop the README panel fills the viewport; on a phone the preview follows its content.
for (const { name, width, height, split, grows } of [
  { name: 'desktop split', width: 1280, height: 900, split: true, grows: true },
  { name: 'mobile preview', width: 390, height: 844, split: false, grows: false },
]) {
  test(`Markdown content stays together when the ${name} viewport grows`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await renderPreview(page, split);
    const preview = page.getByLabel(previewLabel, { exact: true });
    const textPositions = () => preview.getByText(/^(1\.[01]\.0|Workshop images|Draft recovery)/)
      .evaluateAll((elements) => elements.map((element) => {
        const range = document.createRange();
        range.selectNodeContents(element);
        return range.getBoundingClientRect().top;
      }));
    const before = await textPositions();
    const originalPanel = await preview.boundingBox();
    expect(before).toHaveLength(4);

    await page.setViewportSize({ width, height: height + 300 });

    const after = await textPositions();
    const tallerPanel = await preview.boundingBox();
    if (grows) expect(tallerPanel!.height).toBeGreaterThan(originalPanel!.height);
    else expect(tallerPanel!.height).toBeCloseTo(originalPanel!.height);
    for (const [index, top] of before.entries()) {
      expect(Math.abs(after[index] - top)).toBeLessThan(1);
    }
  });
}

test('long Markdown remains scrollable within the split preview', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await renderPreview(page, true, true);
  const preview = page.getByLabel(previewLabel, { exact: true });
  const end = preview.getByText('End of release notes.');
  const originalPanel = await preview.boundingBox();
  await expect(end).not.toBeInViewport();

  await end.scrollIntoViewIfNeeded();

  await expect(end).toBeInViewport();
  expect(await preview.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
  expect((await preview.boundingBox())!.height).toBeCloseTo(originalPanel!.height);
});
