import { expect, test, type Locator, type Page } from '@playwright/test';
import { startBrowserResourceProbe, writeBenchmark, type BenchmarkMetric } from '@daoyuan/config/testing/benchmark';
import { catalogAssetOrigin } from './fixtures/catalog-asset-origin-address';
import { nextFrames, waitForSettledPage } from './fixtures/settle';
import { serveEmptyWeeklyRankings } from './fixtures/weekly-rankings';
import { messages as applauseMessages } from '@daoyuan/applause/ui/messages';
import { modalMessages } from '@daoyuan/modal/messages';
import { translate } from '@daoyuan/i18n/core';
import { wikiGallery, wikiGalleryState, wikiModal } from './fixtures/app-copy';

type Box = NonNullable<Awaited<ReturnType<Locator['boundingBox']>>>;

type PortraitLayoutResponse = {
  firstLayoutFrame: number | null;
  longestFrame: number;
  longestTask: number;
  longTaskSupported: boolean;
};

const TARGET_NAME = '李铭';
const MOBILE_VIEWPORT = { width: 390, height: 844 };

async function openTargetModal(
  page: Page,
  viewport = MOBILE_VIEWPORT,
  targetName = TARGET_NAME,
  version = 'v53',
): Promise<Locator> {
  await page.setViewportSize(viewport);
  await page.goto(`/${version}`);
  const searchButton = page.getByRole('button', { name: wikiGallery('searchCharacters') });
  const searchbox = page.getByRole('searchbox', { name: wikiGallery('searchCharacters') });
  await searchButton.or(searchbox).first().waitFor({ state: 'visible' });
  if (await searchButton.isVisible()) await searchButton.click();
  await searchbox.fill(targetName);
  await page.waitForURL(`**/${version}?q=${encodeURIComponent(targetName)}`);

  const card = page.getByTestId(`character-card-${targetName}`);
  await expect(card).toBeVisible({ timeout: 20_000 });
  await card.getByRole('link', { name: wikiGalleryState('viewCharacterDetails', { p0: targetName }) }).click();

  const dialog = page.getByRole('dialog', { name: targetName, exact: true });
  await expect(dialog).toBeVisible();
  return dialog;
}

async function readBox(locator: Locator, label: string): Promise<Box> {
  await expect(locator, `${label} should be visible`).toBeVisible();
  // The optimistic shell hands over to the loaded dialog; read the box once that element is laid out.
  let box: Box | null = null;
  await expect.poll(async () => (box = await locator.boundingBox()), {
    message: `${label} should have a bounding box`,
  }).not.toBeNull();
  return box!;
}

function expectInsideViewport(box: Box, viewport: { width: number; height: number }) {
  expect(box.x).toBeGreaterThanOrEqual(-1);
  expect(box.y).toBeGreaterThanOrEqual(-1);
  expect(box.x + box.width).toBeLessThanOrEqual(viewport.width + 1);
  expect(box.y + box.height).toBeLessThanOrEqual(viewport.height + 1);
}

function expectContained(inner: Box, outer: Box) {
  expect(inner.x).toBeGreaterThanOrEqual(outer.x - 1);
  expect(inner.y).toBeGreaterThanOrEqual(outer.y - 1);
  expect(inner.x + inner.width).toBeLessThanOrEqual(outer.x + outer.width + 1);
  expect(inner.y + inner.height).toBeLessThanOrEqual(outer.y + outer.height + 1);
}

async function measurePortraitLayoutResponse(
  target: Locator,
): Promise<PortraitLayoutResponse> {
  return target.evaluate((button) => new Promise<PortraitLayoutResponse>((resolve) => {
    if (!(button instanceof HTMLButtonElement)) {
      throw new Error('Portrait control is not a button');
    }
    const dialog = button.closest<HTMLElement>('[role="dialog"]');
    if (!dialog) throw new Error('Portrait control is not inside a dialog');

    const initialHeight = dialog.getBoundingClientRect().height;
    const longTasks: number[] = [];
    const observer = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) longTasks.push(entry.duration);
    });
    let startedAt: number;
    let previousFrame: number;
    const longTaskSupported = PerformanceObserver.supportedEntryTypes.includes('longtask');
    let firstLayoutFrame: number | null = null;
    let longestFrame = 0;

    const sample = (now: number) => {
      longestFrame = Math.max(longestFrame, now - previousFrame);
      previousFrame = now;
      if (
        firstLayoutFrame === null
        && Math.abs(dialog.getBoundingClientRect().height - initialHeight) >= 1
      ) {
        firstLayoutFrame = now - startedAt;
      }

      // A slow response must still be observed beyond the sampling window.
      if (firstLayoutFrame === null || now - startedAt < 1_000) {
        requestAnimationFrame(sample);
        return;
      }

      for (const entry of observer.takeRecords()) longTasks.push(entry.duration);
      observer.disconnect();
      resolve({
        firstLayoutFrame,
        longestFrame,
        longestTask: Math.max(0, ...longTasks),
        longTaskSupported,
      });
    };
    // Long-task entries cover the entire task, including any Playwright
    // locator work before the click. Start the interaction in a fresh frame.
    requestAnimationFrame(() => {
      if (longTaskSupported) {
        observer.observe({ type: 'longtask', buffered: false });
      }
      startedAt = performance.now();
      previousFrame = startedAt;
      button.click();
      requestAnimationFrame(sample);
    });
  }));
}

async function expectPortraitDecoded(image: Locator) {
  await expect.poll(() => image.evaluate((element) => {
    return element instanceof HTMLImageElement
      && element.complete
      && element.naturalWidth > 0;
  })).toBe(true);
}

async function expectPortraitSourceChange(image: Locator, previousSource: string | null) {
  await expect.poll(() => image.getAttribute('src')).not.toBe(previousSource);
  await expectPortraitDecoded(image);
}

async function tap(page: Page, target: Locator) {
  const box = await readBox(target, 'touch target');
  const session = await page.context().newCDPSession(page);
  try {
    await session.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [{
        x: box.x + box.width / 2,
        y: box.y + box.height / 2,
      }],
    });
    await session.send('Input.dispatchTouchEvent', {
      type: 'touchEnd',
      touchPoints: [],
    });
  } finally {
    await session.detach();
  }
}

for (const viewport of [MOBILE_VIEWPORT, { width: 1_280, height: 900 }]) {
  test(`portrait fullscreen preview stays centered across loading and selection at ${viewport.width}px`, async ({ page }) => {
    const name = '许千寻';
    const dialog = await openTargetModal(page, viewport, name);
    const trigger = dialog.getByRole('button', { name: translate(modalMessages, 'en', 'previewLarge', { name }) });
    const preview = page.getByRole('dialog', { name: translate(modalMessages, 'en', 'imagePreview', { name }) });
    const image = preview.getByRole('img', { name, exact: true });
    const runtimeErrors: string[] = [];
    page.on('pageerror', (error) => runtimeErrors.push(error.message));

    async function activatePixels(target: Locator) {
      if (viewport.width === MOBILE_VIEWPORT.width) {
        await tap(page, target);
      } else {
        const box = await readBox(target, 'preview image');
        await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
      }
    }

    async function expectCenteredPixels() {
      await expect.poll(() => preview.locator('img').evaluateAll((images) => {
        const visible = images.filter((img) => img instanceof HTMLImageElement && img.complete && img.naturalWidth > 0
          && Number(getComputedStyle(img).opacity) > 0);
        if (!visible.length) return false;
        return visible.every((img) => {
          const box = img.getBoundingClientRect();
          return Math.abs(box.x + box.width / 2 - window.innerWidth / 2) < 2
            && Math.abs(box.y + box.height / 2 - window.innerHeight / 2) < 2;
        });
      })).toBe(true);
    }

    await trigger.click();
    await expect.poll(() => image.evaluate((img: HTMLImageElement) => (
      img.complete && img.naturalWidth > 0
    ))).toBe(true);
    await expectCenteredPixels();
    await preview.getByRole('button', { name: modalMessages.en.closePreview }).click();
    await expect(preview).toBeHidden();

    let releaseOriginals!: () => void;
    const originalsReleased = new Promise<void>((resolve) => { releaseOriginals = resolve; });
    await page.route(`${catalogAssetOrigin}/**`, async (route) => {
      await originalsReleased;
      await route.continue();
    });
    try {
      await dialog.getByRole('button', { name: "portrait 2" }).click();
      await trigger.click();
      await expectCenteredPixels();

      // Activate the visible backing while the original is still pending. Its
      // interactive original layer must occupy the same visual position.
      const backing = preview.locator('img').filter({ visible: true }).first();
      const fittedImage = await readBox(backing, 'fitted preview image');
      await activatePixels(backing);
      await expect.poll(async () => (await readBox(backing, 'zoomed preview image')).width)
        .toBeGreaterThan(fittedImage.width + 1);
      if (viewport.width !== MOBILE_VIEWPORT.width) {
        await image.evaluate(async (element) => {
          await Promise.all(element.getAnimations().map((animation) => animation.finished));
        });
        const beforePan = await readBox(image, 'zoomed image');
        await page.mouse.move(viewport.width / 2, viewport.height / 2);
        await page.mouse.down();
        await page.mouse.move(viewport.width / 2 + 40, viewport.height / 2 + 30, { steps: 3 });
        await page.mouse.up();
        const afterPan = await readBox(image, 'panned image');
        expect(afterPan.x).toBeGreaterThan(beforePan.x);
        expect(afterPan.y).toBeGreaterThan(beforePan.y);
      }
      await activatePixels(backing);
      await expect.poll(async () => Math.abs(
        (await readBox(backing, 'restored preview image')).width - fittedImage.width,
      )).toBeLessThanOrEqual(1);
      await expectCenteredPixels();
      releaseOriginals();
      await expect.poll(() => image.evaluate((img: HTMLImageElement) => (
        img.complete && img.naturalWidth > 0
      ))).toBe(true);
      await expectCenteredPixels();
      await preview.getByRole('button', { name: modalMessages.en.closePreview }).click();
      await expect(preview).toBeHidden();
      await expect(trigger).toBeFocused();

      await dialog.getByRole('switch', { name: /Use (female|special) portrait/ }).click();
      await trigger.click();
      await expectCenteredPixels();
      expect(runtimeErrors).toEqual([]);
      await preview.getByRole('button', { name: modalMessages.en.closePreview }).click();
      await expect(preview).toBeHidden();
      await trigger.click();
      await expectCenteredPixels();
    } finally {
      releaseOriginals();
      await page.unrouteAll({ behavior: 'wait' });
    }
  });
}

async function drag(page: Page, start: Locator, target: Locator) {
  const [startBox, targetBox] = await Promise.all([
    readBox(start, 'drag start'),
    readBox(target, 'drag target'),
  ]);
  const x = startBox.x + startBox.width / 2;
  const startY = startBox.y + startBox.height / 2;
  const targetY = targetBox.y + targetBox.height / 2;
  const session = await page.context().newCDPSession(page);
  try {
    await session.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [{ x, y: startY }],
    });
    await session.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{ x, y: (startY + targetY) / 2 }],
    });
    await nextFrames(page);
    await session.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{ x, y: targetY }],
    });
    await session.send('Input.dispatchTouchEvent', {
      type: 'touchEnd',
      touchPoints: [],
    });
  } finally {
    await session.detach();
  }
}

test('mobile portrait selection updates layout under constrained CPU', { tag: '@performance-budget' }, async ({
  page,
}, testInfo) => {
  const resourceProbe = await startBrowserResourceProbe(page);
  const dialog = await openTargetModal(page);
  const portraitGroup = dialog.getByRole('group', { name: 'Switch portrait' });
  const firstPortrait = portraitGroup.getByRole('button', { name: "portrait 1" });
  const thirdPortrait = portraitGroup.getByRole('button', { name: "portrait 3" });

  // Decode both endpoints before measuring layout/paint responsiveness. Network
  // variance is a different boundary from the WebView resize regression.
  const portrait = dialog.getByRole('img', { name: TARGET_NAME });
  await thirdPortrait.click();
  await expect(thirdPortrait).toHaveAttribute('aria-pressed', 'true');
  await expectPortraitDecoded(portrait);
  await waitForSettledPage(page);
  await firstPortrait.click();
  await expect(firstPortrait).toHaveAttribute('aria-pressed', 'true');
  await expectPortraitDecoded(portrait);
  await waitForSettledPage(page);

  const session = await page.context().newCDPSession(page);
  const samples: PortraitLayoutResponse[] = [];
  try {
    await session.send('Emulation.setCPUThrottlingRate', { rate: 6 });
    for (const target of [thirdPortrait, firstPortrait, thirdPortrait, firstPortrait]) {
      samples.push(await measurePortraitLayoutResponse(target));
      await expect(target).toHaveAttribute('aria-pressed', 'true');
      await waitForSettledPage(page);
    }
  } finally {
    await session.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    await session.detach();
  }

  await testInfo.attach('portrait-layout-response', {
    body: Buffer.from(JSON.stringify(samples, null, 2)),
    contentType: 'application/json',
  });
  expect(samples.every((sample) => sample.longTaskSupported), 'Chromium must expose Long Tasks').toBe(true);
  const firstLayoutFrames = samples
    .map((sample) => sample.firstLayoutFrame)
    .filter((value): value is number => value !== null);
  const timings = samples.map(({ firstLayoutFrame, longestFrame, longestTask }) => (
    `${firstLayoutFrame?.toFixed(1) ?? 'missing'}/${longestFrame.toFixed(1)}/${longestTask.toFixed(1)}`
  ));
  const diagnostic = `Portrait first layout / longest frame / longest task (ms): ${timings.join(', ')}`;
  expect(firstLayoutFrames, diagnostic).toHaveLength(samples.length);
  const metrics: BenchmarkMetric[] = samples.flatMap((sample) => [
    { name: 'first-layout-frame', unit: 'ms', value: sample.firstLayoutFrame!, targetMs: 75, throttle: 6 },
    { name: 'longest-frame', unit: 'ms', value: sample.longestFrame, targetMs: 60, throttle: 6 },
    { name: 'longest-task', unit: 'ms', value: sample.longestTask, targetMs: 50, throttle: 6 },
  ]);
  console.log('wiki-portrait-layout-report', JSON.stringify({ metrics }));
  await expect(dialog.getByRole('img', { name: TARGET_NAME })).toBeVisible();
  await writeBenchmark(page, 'wiki-portrait-layout', metrics, await resourceProbe.stop());
});

test('wide modal stays inside the viewport while browser height shrinks', async ({ page }) => {
  const dialog = await openTargetModal(page, { width: 1_200, height: 800 });
  expectInsideViewport(await readBox(dialog, 'initial wide dialog'), {
    width: 1_200,
    height: 800,
  });

  const samplesPromise = page.evaluate(() => new Promise<Array<{
    bottom: number;
    viewportHeight: number;
  }>>((resolve) => {
    const samples: Array<{ bottom: number; viewportHeight: number }> = [];
    const startedAt = performance.now();
    const sample = (now: number) => {
      const dialog = document.querySelector<HTMLElement>('[role="dialog"]');
      if (!dialog) throw new Error('Missing dialog');
      samples.push({
        bottom: dialog.getBoundingClientRect().bottom,
        viewportHeight: window.innerHeight,
      });
      if (now - startedAt < 500) requestAnimationFrame(sample);
      else resolve(samples);
    };
    requestAnimationFrame(sample);
  }));
  await page.setViewportSize({ width: 1_200, height: 600 });
  const resizedSamples = (await samplesPromise).filter(
    (sample) => sample.viewportHeight === 600,
  );

  expect(resizedSamples.length).toBeGreaterThan(0);
  expect(resizedSamples.every((sample) => sample.bottom <= sample.viewportHeight + 1))
    .toBe(true);
});

test('portrait reading keeps both gutters on a short mobile viewport', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const dialog = await openTargetModal(page);
  const expand = page.getByRole('button', { name: wikiModal('expandDetails') });
  await expand.click();
  await expect(expand).toBeHidden();
  await page.setViewportSize({ width: 700, height: 320 });

  await expect.poll(() => dialog.evaluate((element) => {
    const { top, bottom } = element.getBoundingClientRect();
    return Math.min(top, innerHeight - bottom);
  })).toBeGreaterThanOrEqual(11);
});

test('a long portrait set stops before the like button', async ({ page }) => {
  // This version carries 18 portraits in the default group, more than the row holds.
  const dialog = await openTargetModal(page, { width: 1_200, height: 900 }, TARGET_NAME, 'v57');
  const portraitGroup = dialog.getByRole('group', { name: 'Switch portrait' });
  await expect(portraitGroup.getByRole('button', {
    name: translate(modalMessages, 'en', 'showLaterNumbers'),
  })).toBeVisible();
  await waitForSettledPage(page);

  const controls = await readBox(portraitGroup, 'portrait controls');
  const like = await readBox(dialog.getByRole('button', {
    name: translate(applauseMessages, 'en', 'applaudCharacter', { p0: TARGET_NAME }),
  }), 'like button');
  expect(controls.x + controls.width).toBeLessThanOrEqual(like.x);
});

test('a long portrait set leaves the like button tappable on a short collapsed cover', async ({ page }) => {
  // Without applause data the button is disabled and receives no press.
  await serveEmptyWeeklyRankings(page);
  const dialog = await openTargetModal(page, { width: 375, height: 667 }, TARGET_NAME, 'v57');
  const expand = page.getByRole('button', { name: wikiModal('expandDetails') });
  await expand.click();
  await expect(expand).toBeHidden();
  await waitForSettledPage(page);

  // A trial click only checks that the control's centre receives the press.
  await dialog.getByRole('button', {
    name: translate(applauseMessages, 'en', 'applaudCharacter', { p0: TARGET_NAME }),
  }).click({ trial: true });
  await dialog.getByRole('group', { name: 'Switch portrait' }).getByRole('button', {
    name: translate(modalMessages, 'en', 'showLaterNumbers'),
  }).click({ trial: true });
});

test('vertical portrait controls stay usable after collapse and touch drag', async ({ page }) => {
  const dialog = await openTargetModal(page);
  const portraitGroup = dialog.getByRole('group', { name: 'Switch portrait' });
  const portraits = portraitGroup.getByRole('button', { name: /^portrait \d+$/ });
  // The named dialog is visible from its optimistic surface on; the portrait
  // controls arrive with the loaded dialog.
  await expect.poll(() => portraits.count()).toBeGreaterThan(4);
  const thirdPortrait = portraits.nth(2);
  const lastPortrait = portraits.last();

  await thirdPortrait.click();
  await expect(thirdPortrait).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: wikiModal('expandDetails') }).click();
  await expect(page.getByRole('button', { name: wikiModal('expandDetails') })).toBeHidden();
  await waitForSettledPage(page);

  await expect(portraitGroup).toBeVisible();
  expectContained(
    await readBox(portraitGroup, 'collapsed portrait controls'),
    await readBox(dialog, 'collapsed dialog'),
  );
  await drag(page, thirdPortrait, lastPortrait);
  await expect(lastPortrait).toHaveAttribute('aria-pressed', 'true');
  await expect(dialog.getByRole('img', { name: TARGET_NAME })).toBeVisible();
});

test('reduced motion settles portrait layout by the next painted frame', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const dialog = await openTargetModal(page);
  const thirdPortrait = dialog
    .getByRole('group', { name: 'Switch portrait' })
    .getByRole('button', { name: "portrait 3" });

  const heights = await thirdPortrait.evaluate((button) => new Promise<{
    initial: number;
    firstPaint: number;
    secondPaint: number;
  }>((resolve) => {
    const dialog = button.closest<HTMLElement>('[role="dialog"]');
    if (!(button instanceof HTMLButtonElement) || !dialog) {
      throw new Error('Missing portrait control dialog');
    }
    const initial = dialog.getBoundingClientRect().height;
    button.click();
    requestAnimationFrame(() => {
      const firstPaint = dialog.getBoundingClientRect().height;
      requestAnimationFrame(() => {
        resolve({
          initial,
          firstPaint,
          secondPaint: dialog.getBoundingClientRect().height,
        });
      });
    });
  }));

  await expect(thirdPortrait).toHaveAttribute('aria-pressed', 'true');
  expect(Math.abs(heights.firstPaint - heights.initial)).toBeGreaterThan(1);
  expect(Math.abs(heights.secondPaint - heights.firstPaint)).toBeLessThanOrEqual(1);
  expectInsideViewport(await readBox(dialog, 'reduced-motion dialog'), MOBILE_VIEWPORT);
});

test('variant selection resets both portrait index and visible geometry', async ({ page }) => {
  const geometryTargetName = '桃夭诺';
  const dialog = await openTargetModal(page, MOBILE_VIEWPORT, geometryTargetName);
  const image = dialog.getByRole('img', { name: geometryTargetName });
  const portraits = dialog
    .getByRole('group', { name: 'Switch portrait' })
    .getByRole('button', { name: /^portrait \d+$/ });
  const secondPortrait = portraits.nth(1);
  const initialSource = await image.getAttribute('src');
  const initialBox = await readBox(dialog, 'first portrait dialog');

  await tap(page, secondPortrait);
  await expect(secondPortrait).toHaveAttribute('aria-pressed', 'true');
  await expectPortraitSourceChange(image, initialSource);
  await waitForSettledPage(page);
  const nonFirstBox = await readBox(dialog, 'non-first portrait dialog');
  expect(Math.abs(nonFirstBox.height - initialBox.height)).toBeGreaterThan(1);

  const variant = dialog.getByRole('switch', { name: /Use (female|special) portrait/ });
  const portraitSource = await image.getAttribute('src');
  const initialVariant = await variant.getAttribute('aria-checked');
  await tap(page, variant);
  await expect(variant).not.toHaveAttribute('aria-checked', initialVariant ?? 'false');
  await expectPortraitSourceChange(image, portraitSource);
  await waitForSettledPage(page);
  const variantBox = await readBox(dialog, 'variant first portrait dialog');

  expect(Math.abs(variantBox.height - nonFirstBox.height)).toBeGreaterThan(1);
  expect(Math.abs(variantBox.height - initialBox.height))
    .toBeLessThan(Math.abs(nonFirstBox.height - initialBox.height));
});
