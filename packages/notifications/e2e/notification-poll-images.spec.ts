import { expect, test, type Page } from '@playwright/test';

import { startNotificationFixture } from './fixtures/center/server';

let fixture: Awaited<ReturnType<typeof startNotificationFixture>>;
test.beforeAll(async () => { fixture = await startNotificationFixture(); });
test.afterAll(async () => { await fixture.close(); });

const pollQuestion = 'Choose the next illustration theme';
const themes = [
  { label: 'Theme 1', images: 3 },
  { label: 'Theme 2', images: 2 },
  { label: 'Theme 3', images: 4 },
  { label: 'Theme 4', images: 5 },
] as const;

async function renderPoll(page: Page) {
  await page.goto(`${fixture.origin}/?mode=poll`);
  await expect(page.getByRole('region', { name: pollQuestion })).toBeVisible();
}

async function renderDrawer(page: Page) {
  await page.goto(`${fixture.origin}/?mode=drawer`);
  await expect(page.getByRole('region', { name: pollQuestion })).toBeVisible();
}

async function renderPreview(page: Page, imageWidth: number, imageHeight: number) {
  await page.goto(`${fixture.origin}/?mode=poll&imageWidth=${imageWidth}&imageHeight=${imageHeight}`);
  await page.getByRole('button', { name: 'Theme 4, image 3', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Theme 4, image 3', exact: true })).toBeVisible();
}

const authoringImages = [
  { shape: 'portrait', width: 600, height: 1600 },
  { shape: 'landscape', width: 1600, height: 900 },
];

test('authoring preview preserves mixed image proportions in one row', async ({ page }) => {
  const viewport = { width: 1280, height: 900 };
  await page.setViewportSize(viewport);
  for (const { shape, width, height } of authoringImages) {
    await page.route(`https://images.example/${shape}.svg`, (route) => route.fulfill({
      contentType: 'image/svg+xml',
      body: `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="coral"/></svg>`,
    }));
  }
  await page.goto(`${fixture.origin}/?mode=authoring-preview`);
  const preview = page.getByRole('region', { name: 'Preview', exact: true });
  for (const { shape, width, height } of authoringImages) {
    const image = preview.getByRole('img', { name: `${shape} example` });
    await expect(image).toBeVisible();
    await image.evaluate((element: HTMLImageElement) => element.decode());
    const bounds = await image.boundingBox();
    if (!bounds) throw new Error('Preview image has no visible bounds');
    expect(bounds.width / bounds.height).toBeCloseTo(width / height, 2);
    expect(bounds.x).toBeGreaterThanOrEqual(0);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(viewport.width);
  }
});

for (const { name, width, height } of [
  { name: 'desktop', width: 1280, height: 900 },
  { name: 'mobile', width: 390, height: 844 },
]) {
  test(`each theme shows its example images without overflow on ${name}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await renderPoll(page);
    const poll = page.getByRole('region', { name: pollQuestion });

    for (const theme of themes) {
      const images = poll.getByRole('img', { name: new RegExp(`^${theme.label}, image `) });
      await expect(images).toHaveCount(theme.images);
      // The choice name stays the plain option label even though images join the choice.
      await expect(poll.getByRole('radio', { name: theme.label, exact: true })).toBeAttached();
    }
    await expect(poll.getByRole('img')).toHaveCount(themes.reduce((total, theme) => total + theme.images, 0));

    for (const image of await poll.getByRole('img').all()) {
      await expect(image).toBeVisible();
      expect(await image.evaluate((element) => (element as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
      expect(await image.evaluate((element) => (element as HTMLImageElement).naturalHeight)).toBeGreaterThan(0);
    }

    // The explanatory body still leads the poll.
    const body = await page.getByText('Review each theme’s example images').boundingBox();
    const firstChoice = await poll.getByRole('radio', { name: 'Theme 1', exact: true }).boundingBox();
    expect(body!.y).toBeLessThan(firstChoice!.y);

    // Images never stretch the choice or the page horizontally.
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    for (const option of await poll.locator('.c-notifications__choice').all()) {
      expect(await option.evaluate((element) => element.scrollWidth)).toBeLessThanOrEqual(await option.evaluate((element) => element.clientWidth) + 1);
      const choiceBox = await option.boundingBox();
      for (const image of await option.getByRole('img').all()) {
        const box = await image.boundingBox();
        expect(box!.x).toBeGreaterThanOrEqual(choiceBox!.x - 1);
        expect(box!.x + box!.width).toBeLessThanOrEqual(choiceBox!.x + choiceBox!.width + 1);
      }
    }

    // All thumbnails share one rendered height.
    const heights = await poll.getByRole('img').evaluateAll((elements) => elements.map((element) => element.getBoundingClientRect().height));
    for (const renderedHeight of heights) expect(renderedHeight).toBeCloseTo(heights[0], 1);

    // The submit action is a centered pill.
    const actions = await poll.locator('.c-notifications__poll-actions').boundingBox();
    const submit = await page.getByRole('button', { name: 'Submit vote' }).boundingBox();
    expect(submit!.x + submit!.width / 2).toBeCloseTo(actions!.x + actions!.width / 2, 0);
    const submitRadius = await page.getByRole('button', { name: 'Submit vote' }).evaluate((element) => parseFloat(getComputedStyle(element).borderTopLeftRadius));
    expect(submitRadius).toBeGreaterThanOrEqual(submit!.height / 2 - 1);
  });
}

test('five images of one theme wrap within the choice on mobile but share one row on desktop', async ({ page }) => {
  const themeFour = () => page.getByRole('img', { name: /^Theme 4, image / });

  await page.setViewportSize({ width: 390, height: 844 });
  await renderPoll(page);
  const mobileTops = await themeFour().evaluateAll((elements) => elements.map((element) => element.getBoundingClientRect().top));
  expect(new Set(mobileTops).size).toBeGreaterThan(1);

  await page.setViewportSize({ width: 1280, height: 900 });
  const desktopTops = await themeFour().evaluateAll((elements) => elements.map((element) => element.getBoundingClientRect().top));
  expect(new Set(desktopTops).size).toBe(1);
});

test('the mobile drawer anchors to the bottom, caps at 92dvh and scrolls long image polls internally', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await renderDrawer(page);
  const drawer = page.locator('.c-drawer__content');
  await expect.poll(async () => {
    const box = await drawer.boundingBox();
    return box!.y + box!.height;
  }).toBeCloseTo(844, 0);
  const box = await drawer.boundingBox();
  expect(box!.height).toBeLessThanOrEqual(844 * 0.92 + 1);
  expect(box!.y + box!.height).toBeCloseTo(844, 0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);

  const scroll = page.locator('.c-notifications__scroll');
  const metrics = await scroll.evaluate((element) => ({ scrollHeight: element.scrollHeight, clientHeight: element.clientHeight }));
  expect(metrics.scrollHeight).toBeGreaterThan(metrics.clientHeight);

  const lastImage = page.getByRole('img', { name: 'Theme 4, image 5' });
  await expect(lastImage).not.toBeInViewport();
  await lastImage.scrollIntoViewIfNeeded();
  await expect(lastImage).toBeInViewport();

  // Scrolling the region neither grows nor moves the drawer surface.
  const scrolledBox = await drawer.boundingBox();
  expect(scrolledBox!.height).toBeCloseTo(box!.height, 0);
  expect(scrolledBox!.y + scrolledBox!.height).toBeCloseTo(844, 0);
});

for (const { name, width, height, imageWidth, imageHeight } of [
  { name: 'desktop', width: 1280, height: 900, imageWidth: 1600, imageHeight: 900 },
  { name: 'mobile', width: 390, height: 844, imageWidth: 600, imageHeight: 1600 },
]) {
  test(`the enlarged preview keeps a ${imageWidth}x${imageHeight} image inside the ${name} viewport`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await renderPreview(page, imageWidth, imageHeight);

    // The lightbox surface and its backdrop cover the whole viewport above the detail layer.
    const dialog = page.getByRole('dialog', { name: 'Theme 4, image 3' });
    await expect(dialog).toBeVisible();
    const dialogBox = await dialog.boundingBox();
    expect(dialogBox!.x).toBeCloseTo(0, 0);
    expect(dialogBox!.y).toBeCloseTo(0, 0);
    expect(dialogBox!.width).toBeCloseTo(width, 0);
    expect(dialogBox!.height).toBeCloseTo(height, 0);
    const overlayBox = await page.locator('.c-notifications__image-preview-overlay').boundingBox();
    expect(overlayBox!.width).toBeCloseTo(width, 0);
    expect(overlayBox!.height).toBeCloseTo(height, 0);

    const image = page.getByRole('img', { name: 'Theme 4, image 3' });
    await expect(image).toBeVisible();
    const box = await image.boundingBox();
    expect(box!.x).toBeGreaterThanOrEqual(-1);
    expect(box!.y).toBeGreaterThanOrEqual(-1);
    expect(box!.x + box!.width).toBeLessThanOrEqual(width + 1);
    expect(box!.y + box!.height).toBeLessThanOrEqual(height + 1);
    // The full aspect ratio stays intact (contain, never cropped).
    expect(box!.width / box!.height).toBeCloseTo(imageWidth / imageHeight, 1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);

    // Prev/next controls sit in one centered pill above the bottom edge, past the image.
    const controls = page.locator('.c-notifications__image-preview-controls');
    await expect(controls).toBeVisible();
    await expect(controls.getByRole('button', { name: 'Previous image' })).toBeVisible();
    await expect(controls.getByRole('button', { name: 'Next image' })).toBeVisible();
    await expect(controls.getByText('12 / 14')).toBeVisible();
    const controlsBox = await controls.boundingBox();
    expect(controlsBox!.x + controlsBox!.width / 2).toBeCloseTo(width / 2, 0);
    expect(controlsBox!.y + controlsBox!.height).toBeLessThanOrEqual(height + 1);
    expect(controlsBox!.y).toBeGreaterThanOrEqual(box!.y + box!.height - 1);
    const controlsRadius = await controls.evaluate((element) => parseFloat(getComputedStyle(element).borderTopLeftRadius));
    expect(controlsRadius).toBeGreaterThanOrEqual(controlsBox!.height / 2 - 1);
    for (const nav of await controls.getByRole('button').all()) {
      const navBox = await nav.boundingBox();
      const navRadius = await nav.evaluate((element) => parseFloat(getComputedStyle(element).borderTopLeftRadius));
      expect(navRadius).toBeGreaterThanOrEqual(navBox!.height / 2 - 1);
    }

    await expect(page.getByRole('button', { name: 'Close image preview' })).toBeVisible();
  });
}

test('reduced motion hides outgoing preview media instead of animating it away', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 390, height: 844 });
  await renderPreview(page, 600, 1600);
  const dialog = page.getByRole('dialog', { name: 'Theme 4, image 3', exact: true });
  await dialog.getByRole('button', { name: 'Next image' }).click();
  // Real gallery navigation mounts the outgoing media; reduced motion must hide it.
  await expect(page.getByRole('dialog', { name: 'Theme 4, image 4', exact: true }).getByRole('img', { name: 'Theme 4, image 4', exact: true })).toBeVisible();
  const outgoing = page.getByRole('dialog', { name: 'Theme 4, image 4', exact: true }).locator('img[aria-hidden="true"]');
  await expect(outgoing).toBeAttached();
  await expect(outgoing).toBeHidden();
});
