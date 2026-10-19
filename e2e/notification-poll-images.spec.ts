import { fileURLToPath } from 'node:url';

import { expect, test, type Page } from '@playwright/test';

/* CSS fixture: render the notification detail's semantic poll markup with the real
   owning styles, without requiring actors, sessions or a second renderer. */
const pollQuestion = 'Choose the next illustration theme';
const themes = [
  { label: 'Theme 1', images: 3 },
  { label: 'Theme 2', images: 2 },
  { label: 'Theme 3', images: 4 },
  { label: 'Theme 4', images: 5 },
] as const;

function schematic(theme: number, index: number, width = 400, height = 300) {
  const hue = (theme * 70 + index * 24) % 360;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="${width}" height="${height}" fill="hsl(${hue} 40% 30%)"/><rect x="24" y="24" width="${width - 48}" height="${height - 48}" fill="none" stroke="hsl(${hue} 70% 75%)" stroke-width="6"/><text x="40" y="${height / 2 + 20}" font-size="64" fill="white" font-family="sans-serif">T${theme}-${index}</text></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

function choice(label: string, imageCount: number) {
  const images = Array.from({ length: imageCount }, (_, index) => index + 1)
    .map((image) => `
      <button type="button" class="c-notifications__choice-image-button">
        <img class="c-notifications__choice-image" src="${schematic(Number(label.at(-1)), image)}" alt="${label}, image ${image}" loading="lazy" />
      </button>`)
    .join('');
  return `
    <div class="c-notifications__choice">
      <label class="c-notifications__choice-select">
        <input type="radio" name="poll" />
        <span>${label}</span>
      </label>
      <div class="c-notifications__choice-images">${images}</div>
    </div>
  `;
}

const detailMarkup = `
  <article class="c-notifications__detail">
    <header class="c-notifications__detail-header">
      <h2 class="c-notifications__detail-title">Next illustration theme</h2>
    </header>
    <div class="c-notifications__detail-body">
      <p>Review each theme’s example images and schematic, then vote for the next illustration theme.</p>
    </div>
    <section class="c-notifications__poll" aria-label="${pollQuestion}">
      <form>
        <fieldset>
          <legend>${pollQuestion}</legend>
          <p class="c-notifications__hint">Choose one option</p>
          <div class="c-notifications__choices">
            ${themes.map((theme) => choice(theme.label, theme.images)).join('')}
          </div>
          <div class="c-notifications__poll-actions">
            <button type="submit" class="c-notifications__poll-submit">Submit vote</button>
          </div>
        </fieldset>
      </form>
    </section>
  </article>
`;

async function addOwningStyles(page: Page, extraPaths: string[] = []) {
  await page.addStyleTag({ content: `
    * { box-sizing: border-box; }
    body { margin: 0; padding: 1rem 0; background: var(--bg); color: var(--text); font-family: sans-serif; }
  ` });
  for (const path of [
    '../packages/ui/src/styles/tokens.css',
    '../packages/notifications/src/ui/notification-center.css',
    ...extraPaths,
  ]) {
    await page.addStyleTag({ path: fileURLToPath(new URL(path, import.meta.url)) });
  }
}

/** Stand-in for the centered detail dialog: min(92vw, 40rem) content column. */
async function renderPoll(page: Page) {
  await page.setContent(`
    <html lang="en"><head>
      <meta name="viewport" content="width=device-width, initial-scale=1" />
      <title>Notification poll images fixture</title>
    </head><body>
      <div style="width: min(92vw, 40rem); margin: 0 auto;">
        ${detailMarkup}
      </div>
    </body></html>
  `);
  await addOwningStyles(page);
}

/** Stand-in for the mobile bottom drawer: fixed surface capped at 92dvh. */
async function renderDrawer(page: Page) {
  await page.setContent(`
    <html lang="en"><head>
      <meta name="viewport" content="width=device-width, initial-scale=1" />
      <title>Notification drawer images fixture</title>
    </head><body>
      <div class="c-drawer__content c-notifications c-notifications--drawer">
        <div class="c-drawer__handle"></div>
        <div class="c-notifications__header"><span class="c-notifications__title">Notifications</span></div>
        <div class="c-notifications__scroll" data-vaul-no-drag>
          ${detailMarkup}
        </div>
      </div>
    </body></html>
  `);
  await addOwningStyles(page, ['../packages/ui/src/styles/drawer.css']);
}

/** Stand-in for the fullscreen lightbox preview over the detail surface. */
async function renderPreview(page: Page, src: string) {
  const chevron = (path: string) => `
    <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none"
      stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${path}"/></svg>`;
  await page.setContent(`
    <html lang="en"><head>
      <meta name="viewport" content="width=device-width, initial-scale=1" />
      <title>Notification image preview fixture</title>
    </head><body>
      <div class="c-dialog__overlay c-notifications__image-preview-overlay"></div>
      <div role="dialog" aria-label="Theme 4, image 5" class="c-dialog__content c-notifications__image-preview">
        <button type="button" class="c-dialog__close" aria-label="Close image preview">
          <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none"
            stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>
        </button>
        <div class="c-notifications__image-preview-stage">
          <img class="c-notifications__image-preview-img" src="${src}" alt="Theme 4, image 5" />
        </div>
        <div class="c-notifications__image-preview-chrome">
          <h2 class="c-notifications__image-preview-title">Theme 4, image 5</h2>
          <div class="c-notifications__image-preview-controls">
            <button type="button" class="c-notifications__image-preview-nav" aria-label="Previous image">${chevron('m15 18-6-6 6-6')}</button>
            <span class="c-notifications__image-preview-counter">12 / 14</span>
            <button type="button" class="c-notifications__image-preview-nav" aria-label="Next image">${chevron('m9 18 6-6-6-6')}</button>
          </div>
        </div>
      </div>
    </body></html>
  `);
  await addOwningStyles(page, ['../packages/ui/src/styles/dialog.css']);
}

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
    await renderPreview(page, schematic(4, 5, imageWidth, imageHeight));

    // The lightbox surface and its backdrop cover the whole viewport above the detail layer.
    const dialog = page.getByRole('dialog', { name: 'Theme 4, image 5' });
    await expect(dialog).toBeVisible();
    const dialogBox = await dialog.boundingBox();
    expect(dialogBox!.x).toBeCloseTo(0, 0);
    expect(dialogBox!.y).toBeCloseTo(0, 0);
    expect(dialogBox!.width).toBeCloseTo(width, 0);
    expect(dialogBox!.height).toBeCloseTo(height, 0);
    const overlayBox = await page.locator('.c-notifications__image-preview-overlay').boundingBox();
    expect(overlayBox!.width).toBeCloseTo(width, 0);
    expect(overlayBox!.height).toBeCloseTo(height, 0);

    const image = page.getByRole('img', { name: 'Theme 4, image 5' });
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
  await renderPreview(page, schematic(4, 5, 600, 1600));
  // The component keeps exited media mounted until the exit animation ends; without motion
  // that callback never fires, so the owning styles must keep it invisible.
  await page.locator('.c-notifications__image-preview-stage').evaluate((stage) => {
    const outgoing = document.createElement('img');
    outgoing.className = 'c-notifications__image-preview-img c-notifications__image-preview-img--out';
    stage.prepend(outgoing);
  });
  await expect(page.locator('.c-notifications__image-preview-img--out')).toBeHidden();
  await expect(page.getByRole('img', { name: 'Theme 4, image 5' })).toBeVisible();
});
