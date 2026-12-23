import { expect, test, type Page } from '@playwright/test';
import {
  bounds,
  expectAbove,
  expectAligned,
  expectContained,
  expectContainedHorizontally,
  expectNoPageOverflow,
  settleAnimations,
  type Box,
} from '@daoyuan/config/testing/browser-geometry';
import { translate, type MessageParameters } from '@daoyuan/i18n/core';
import { uiMessages } from '@daoyuan/ui/messages';

import { messages as administrationMessages } from '../src/administration/ui/messages';
import { notificationMessages } from '../src/ui/messages';
import { startNotificationFixture } from './fixtures/center/server';
import { longOptionLabel } from './fixtures/center/values';

let fixture: Awaited<ReturnType<typeof startNotificationFixture>>;
test.beforeAll(async () => { fixture = await startNotificationFixture(); });
test.afterAll(async () => { await fixture.close(); });

const t = (key: keyof typeof notificationMessages.en, parameters?: MessageParameters) =>
  translate(notificationMessages, 'en', key, parameters);
/** The shared lightbox's own controls. */
const ui = (key: keyof typeof uiMessages.en) => translate(uiMessages, 'en', key);
/** A choice image's name: its theme's label and its number. */
const imageName = (label: string, number: number | string) => t('optionImage', { label, number });
const imageOfTheme = (label: string) => new RegExp(`^${imageName(label, '\0').split('\0')[0]}`, 'u');

/** The layout viewport, without a scrollbar. */
async function viewport(page: Page): Promise<Box> {
  return page.evaluate(() => ({
    x: 0, y: 0, width: document.documentElement.clientWidth, height: document.documentElement.clientHeight,
  }));
}

// The fixture's poll, its themes and their image counts.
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
  await page.getByRole('button', { name: imageName('Theme 4', 3), exact: true }).click();
  await expect(page.getByRole('dialog', { name: imageName('Theme 4', 3), exact: true })).toBeVisible();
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
  const preview = page.getByRole('region', { name: translate(administrationMessages, 'en', 'preview'), exact: true });
  for (const { shape, width, height } of authoringImages) {
    const image = preview.getByRole('img', { name: `${shape} example` });
    await expect(image).toBeVisible();
    await image.evaluate((element: HTMLImageElement) => element.decode());
    const box = await bounds(image);
    expect(box.width / box.height).toBeCloseTo(width / height, 2);
    await expectContainedHorizontally(box, { x: 0, y: 0, ...viewport });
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
      const images = poll.getByRole('img', { name: imageOfTheme(theme.label) });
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
    await expectNoPageOverflow(page);
    for (const option of await poll.locator('.c-notifications__choice').all()) {
      expect(await option.evaluate((element) => element.scrollWidth)).toBeLessThanOrEqual(await option.evaluate((element) => element.clientWidth) + 1);
      for (const image of await option.getByRole('img').all()) await expectContainedHorizontally(image, option);
    }

    // All thumbnails share one rendered height.
    const heights = await poll.getByRole('img').evaluateAll((elements) => elements.map((element) => element.getBoundingClientRect().height));
    for (const renderedHeight of heights) expect(renderedHeight).toBeCloseTo(heights[0], 1);

    // The submit action is a centered pill.
    const actions = await poll.locator('.c-notifications__poll-actions').boundingBox();
    const submit = await page.getByRole('button', { name: t('submit') }).boundingBox();
    expect(submit!.x + submit!.width / 2).toBeCloseTo(actions!.x + actions!.width / 2, 0);
    const submitRadius = await page.getByRole('button', { name: t('submit') }).evaluate((element) => parseFloat(getComputedStyle(element).borderTopLeftRadius));
    expect(submitRadius).toBeGreaterThanOrEqual(submit!.height / 2 - 1);
  });
}

test('five images of one theme wrap within the choice on mobile but share one row on desktop', async ({ page }) => {
  const themeFour = () => page.getByRole('img', { name: imageOfTheme('Theme 4') });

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
  // The drawer surface carries no role of its own; the dialog role sits on the whole layer.
  const drawer = page.locator('.c-drawer__content');
  const frame = await viewport(page);
  await expect(async () => expectAligned(await bounds(drawer), frame, 'bottom')).toPass();
  const box = await bounds(drawer);
  expect(box.height, 'capped at 92dvh').toBeLessThanOrEqual(frame.height * 0.92 + 1);
  await expectNoPageOverflow(page);

  const scroll = page.locator('.c-notifications__scroll');
  const metrics = await scroll.evaluate((element) => ({ scrollHeight: element.scrollHeight, clientHeight: element.clientHeight }));
  expect(metrics.scrollHeight).toBeGreaterThan(metrics.clientHeight);

  const lastImage = page.getByRole('img', { name: imageName('Theme 4', 5) });
  await expect(lastImage).not.toBeInViewport();
  await lastImage.scrollIntoViewIfNeeded();
  await expect(lastImage).toBeInViewport();

  // Scrolling the region neither grows nor moves the drawer surface.
  const scrolledBox = await bounds(drawer);
  expect(Math.abs(scrolledBox.height - box.height)).toBeLessThanOrEqual(1);
  expectAligned(scrolledBox, frame, 'bottom');
});

for (const { name, width, height, imageWidth, imageHeight } of [
  { name: 'desktop', width: 1280, height: 900, imageWidth: 1600, imageHeight: 900 },
  { name: 'mobile', width: 390, height: 844, imageWidth: 600, imageHeight: 1600 },
]) {
  test(`the enlarged preview keeps a ${imageWidth}x${imageHeight} image inside the ${name} viewport`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await renderPreview(page, imageWidth, imageHeight);

    // The lightbox surface and its backdrop cover the whole viewport above the detail layer.
    const dialog = page.getByRole('dialog', { name: imageName('Theme 4', 3), exact: true });
    await expect(dialog).toBeVisible();
    const frame = await viewport(page);
    // The backdrop has no role; it is the layer behind the dialog.
    for (const layer of [await bounds(dialog), await bounds(page.locator('.c-notifications__image-preview-overlay'))]) {
      for (const edge of ['left', 'top', 'right', 'bottom'] as const) expectAligned(layer, frame, edge);
    }

    const image = page.getByRole('img', { name: imageName('Theme 4', 3), exact: true });
    await expect(image).toBeVisible();
    const box = await bounds(image);
    await expectContained(box, frame);
    // The full aspect ratio stays intact (contain, never cropped).
    expect(box.width / box.height).toBeCloseTo(imageWidth / imageHeight, 1);
    await expectNoPageOverflow(page);

    // Prev/next controls sit in one centered pill above the bottom edge, past the image.
    const controls = page.locator('.c-image-lightbox__controls');
    await expect(controls).toBeVisible();
    await expect(controls.getByRole('button', { name: ui('previousImage') })).toBeVisible();
    await expect(controls.getByRole('button', { name: ui('nextImage') })).toBeVisible();
    // The fixture's twelfth of fourteen poll images.
    await expect(controls.getByText('12 / 14')).toBeVisible();
    const controlsBox = await bounds(controls);
    expectAligned(controlsBox, frame, 'centerX');
    await expectContained(controlsBox, frame);
    expect(controlsBox.y).toBeGreaterThanOrEqual(box.y + box.height - 1);
    const controlsRadius = await controls.evaluate((element) => parseFloat(getComputedStyle(element).borderTopLeftRadius));
    expect(controlsRadius).toBeGreaterThanOrEqual(controlsBox.height / 2 - 1);
    for (const nav of await controls.getByRole('button').all()) {
      const navBox = await nav.boundingBox();
      const navRadius = await nav.evaluate((element) => parseFloat(getComputedStyle(element).borderTopLeftRadius));
      expect(navRadius).toBeGreaterThanOrEqual(navBox!.height / 2 - 1);
    }

    await expect(page.getByRole('button', { name: t('closeImagePreview') })).toBeVisible();
  });
}

/**
 * Opens the fourth theme's third image under its plain label or the longest accepted one. The fixture's images keep
 * their own alt text, so the thumbnail and the enlarged image keep their names while the dialog takes the label.
 */
async function openLabelledPreview(page: Page, label: string) {
  await page.goto(`${fixture.origin}/?mode=poll${label === longOptionLabel ? '&longLabel' : ''}`);
  await page.getByRole('button', { name: imageName('Theme 4', 3), exact: true }).click();
  const dialog = page.getByRole('dialog', { name: imageName(label, 3), exact: true });
  await expect(dialog).toBeVisible();
  const image = dialog.getByRole('img', { name: imageName('Theme 4', 3), exact: true });
  await expect(image).toBeVisible();
  await settleAnimations(page);
  return { dialog, image };
}

// A short screen at each step where the preview gives its title less room.
const shortViewports = [{ width: 320, height: 256 }, { width: 390, height: 440 }] as const;

for (const { width, height } of shortViewports) {
  for (const [length, label] of [['short', 'Theme 4'], ['long', longOptionLabel]] as const) {
    test(`a ${length} choice label keeps the enlarged image, title and controls apart at ${width}x${height}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      const { dialog, image } = await openLabelledPreview(page, label);
      const frame = await viewport(page);

      const imageBox = await bounds(image);
      expect(imageBox.height).toBeGreaterThan(0);
      await expectContained(imageBox, frame);
      const title = dialog.getByRole('heading', { name: imageName(label, 3), exact: true });
      const titleBox = await bounds(title);
      await expectContained(titleBox, frame);
      expectAbove(imageBox, titleBox);
      const next = dialog.getByRole('button', { name: ui('nextImage') });
      const nextBox = await bounds(next);
      await expectContained(nextBox, frame);
      expectAbove(titleBox, nextBox);

      // A real pointer reaches the next image, and the dialog keeps the whole label in its name.
      await next.click();
      await expect(page.getByRole('dialog', { name: imageName(label, 4), exact: true })).toBeVisible();
    });
  }

  test(`a choice label at its limit leaves the enlarged image most of its height at ${width}x${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    const plain = await bounds((await openLabelledPreview(page, 'Theme 4')).image);
    const long = await bounds((await openLabelledPreview(page, longOptionLabel)).image);
    expect(long.height).toBeGreaterThanOrEqual(plain.height * 0.75);
  });
}

test('reduced motion hides outgoing preview media instead of animating it away', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 390, height: 844 });
  await renderPreview(page, 600, 1600);
  const dialog = page.getByRole('dialog', { name: imageName('Theme 4', 3), exact: true });
  await dialog.getByRole('button', { name: ui('nextImage') }).click();
  const next = page.getByRole('dialog', { name: imageName('Theme 4', 4), exact: true });
  await expect(next.getByRole('img', { name: imageName('Theme 4', 4), exact: true })).toBeVisible();
  // The outgoing image is hidden from the accessibility tree, so it is found by that state.
  await expect(next.locator('img[aria-hidden="true"]')).toBeHidden();
});
