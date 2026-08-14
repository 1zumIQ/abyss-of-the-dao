import { expect, test, type Locator, type Page } from '@playwright/test';

type Box = NonNullable<Awaited<ReturnType<Locator['boundingBox']>>>;

type PortraitTransitionSample = {
  elapsed: number;
  modalHeight: number;
  modalY: number;
  mediaHeight: number;
  mediaRight: number;
  previewHeight: number;
  railHeight: number;
  railRight: number;
  thumbTop: number;
};

type ModalViewport = {
  width: number;
  height: number;
};

type ViewportResizeSample = {
  modalBottom: number;
  viewportHeight: number;
};

type RailResizeSample = {
  digitSize: number;
  mediaHeight: number;
  railHeight: number;
  thumbSize: number;
  thumbTop: number;
};

type ReducedMotionResizeSample = {
  itemMarginTop: number;
  itemWidth: number;
  mediaHeight: number;
  previewHeight: number;
  trackWidth: number;
};

const TARGET_NAME = '李铭';
const GEOMETRY_TOLERANCE = 1;
const MOBILE_VIEWPORT = { width: 390, height: 844 } satisfies ModalViewport;

async function openTargetModal(
  page: Page,
  viewport: ModalViewport = MOBILE_VIEWPORT,
): Promise<Locator> {
  await page.setViewportSize(viewport);
  await page.goto('/v53');
  const searchButton = page.getByRole('button', { name: '搜索人物' });
  const searchbox = page.getByRole('searchbox', { name: '搜索人物' });
  await searchButton.or(searchbox).first().waitFor({ state: 'visible' });
  if (await searchButton.isVisible()) await searchButton.click();
  await searchbox.fill(TARGET_NAME);
  await page.waitForURL(`**/v53?q=${encodeURIComponent(TARGET_NAME)}`);

  const card = page.getByTestId(`character-card-${TARGET_NAME}`);
  await expect(card).toBeVisible({ timeout: 20_000 });
  await card.getByRole('link', { name: `查看 ${TARGET_NAME} 详情` }).click();

  const dialog = page.getByRole('dialog', { name: TARGET_NAME, exact: true });
  await expect(dialog).toBeVisible();
  return dialog;
}

async function readBox(locator: Locator, label: string): Promise<Box> {
  await expect(locator, `${label} should be visible`).toBeVisible();
  const box = await locator.boundingBox();
  if (!box) throw new Error(`Missing bounding box for ${label}`);
  return box;
}

function right(box: Box) {
  return box.x + box.width;
}

function bottom(box: Box) {
  return box.y + box.height;
}

function normalizedProgress(value: number, start: number, end: number) {
  return (value - start) / (end - start);
}

function expectContained(inner: Box, outer: Box) {
  expect(inner.x).toBeGreaterThanOrEqual(outer.x - GEOMETRY_TOLERANCE);
  expect(inner.y).toBeGreaterThanOrEqual(outer.y - GEOMETRY_TOLERANCE);
  expect(right(inner)).toBeLessThanOrEqual(right(outer) + GEOMETRY_TOLERANCE);
  expect(bottom(inner)).toBeLessThanOrEqual(bottom(outer) + GEOMETRY_TOLERANCE);
}

function expectNotIntersecting(subject: Box, obstacle: Box) {
  const overlapWidth = Math.min(right(subject), right(obstacle))
    - Math.max(subject.x, obstacle.x);
  const overlapHeight = Math.min(bottom(subject), bottom(obstacle))
    - Math.max(subject.y, obstacle.y);

  expect(overlapWidth <= 0 || overlapHeight <= 0).toBe(true);
}

async function expectVerticalRailGeometry(dialog: Locator) {
  const media = dialog.locator('.c-character-modal__media');
  const rail = dialog.locator('.c-character-modal__portrait-index-switch');
  const variant = dialog.locator('.c-character-modal__portrait-variant-switch');
  const applause = dialog.locator('.c-character-applause-pill--modal');
  const close = dialog.getByRole('button', { name: '关闭详情' });
  const digits = rail.getByRole('button', { name: /^第 \d+ 张立绘$/ });

  await expect(rail).toHaveClass(/c-portrait-switch--vertical/);
  expect(await digits.count()).toBeGreaterThan(4);

  const digitBoxes = await digits.evaluateAll((elements) => elements.map((element) => {
    const rect = element.getBoundingClientRect();
    return {
      x: rect.x,
      y: rect.y,
      width: rect.width,
      height: rect.height,
    };
  }));
  const firstCenterX = digitBoxes[0]!.x + digitBoxes[0]!.width / 2;
  for (const [index, digit] of digitBoxes.entries()) {
    const centerX = digit.x + digit.width / 2;
    expect(Math.abs(centerX - firstCenterX)).toBeLessThanOrEqual(GEOMETRY_TOLERANCE);
    if (index > 0) expect(digit.y).toBeGreaterThan(digitBoxes[index - 1]!.y);
  }

  const [mediaBox, railBox, variantBox, applauseBox, closeBox] = await Promise.all([
    readBox(media, 'portrait media'),
    readBox(rail, 'portrait index rail'),
    readBox(variant, 'portrait variant switch'),
    readBox(applause, 'applause control'),
    readBox(close, 'close control'),
  ]);

  expectContained(railBox, mediaBox);
  expect(railBox.x).toBeGreaterThanOrEqual(mediaBox.x + mediaBox.width / 2);
  expect(right(mediaBox) - right(railBox)).toBeLessThan(railBox.width);

  for (const obstacle of [variantBox, applauseBox, closeBox]) {
    expectNotIntersecting(railBox, obstacle);
  }

  await digits.nth(3).dispatchEvent('pointerover', { pointerType: 'mouse' });
  const preview = dialog.locator('.c-modal-portrait-preview--vertical');
  const previewBox = await readBox(preview, 'vertical portrait preview');
  expectContained(previewBox, mediaBox);
  // The container carries fade padding that may extend under the rail; the
  // visible cards must stay clear of it.
  const activeCardBox = await readBox(
    preview.locator('[data-active="true"]'),
    'active preview card',
  );
  expect(right(activeCardBox)).toBeLessThanOrEqual(railBox.x);

  await rail.dispatchEvent('pointerout', { pointerType: 'mouse' });
  await expect(preview).toHaveCount(0);
}

async function expectVerticalTouchDrag(
  page: Page,
  dialog: Locator,
  startIndex = 0,
  targetIndex?: number,
) {
  const rail = dialog.locator('.c-character-modal__portrait-index-switch');
  const digits = rail.getByRole('button', { name: /^第 \d+ 张立绘$/ });
  const resolvedTargetIndex = targetIndex ?? (await digits.count()) - 1;
  const startBox = await readBox(digits.nth(startIndex), 'drag start portrait index');
  const targetBox = await readBox(
    digits.nth(resolvedTargetIndex),
    'drag target portrait index',
  );
  const preview = dialog.locator('.c-modal-portrait-preview--vertical');
  const thumb = rail.locator('.c-portrait-switch__thumb');
  const initialThumbBox = await readBox(thumb, 'portrait index thumb');
  const session = await page.context().newCDPSession(page);

  try {
    await session.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [{
        x: startBox.x + startBox.width / 2,
        y: startBox.y + startBox.height / 2,
      }],
    });
    await session.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{
        x: targetBox.x + targetBox.width / 2,
        y: targetBox.y + targetBox.height / 2,
      }],
    });

    await expect(rail).toHaveClass(/c-portrait-switch--dragging/);
    const draggedThumbBox = await readBox(thumb, 'dragged portrait index thumb');
    expect(draggedThumbBox.y).toBeGreaterThan(initialThumbBox.y);
    await expect(preview).toBeVisible();
    await expect(preview.locator('[data-active="true"]')).toBeVisible();

    await Promise.all([
      expect(preview).toHaveAttribute('data-state', 'exiting', { timeout: 1_000 }),
      session.send('Input.dispatchTouchEvent', {
        type: 'touchEnd',
        touchPoints: [],
      }),
    ]);
  } finally {
    await session.detach();
  }

  await expect(preview).toHaveCount(0, { timeout: 1_000 });
  await expect(digits.nth(resolvedTargetIndex)).toHaveAttribute('aria-pressed', 'true');
}

test('mobile modal follows portrait media through stable normal flow', async ({ page }) => {
  const dialog = await openTargetModal(page);
  const media = dialog.locator('.c-character-modal__media');
  const rail = dialog.locator('.c-character-modal__portrait-index-switch');
  const thirdPortrait = rail.getByRole('button', { name: '第 3 张立绘' });
  await thirdPortrait.dispatchEvent('pointerover', { pointerType: 'mouse' });
  const preview = dialog.locator('.c-modal-portrait-preview--vertical');
  await expect(preview).toBeVisible();
  await page.waitForTimeout(200);
  const initialModalBox = await readBox(dialog, 'initial modal frame');
  const initialMediaBox = await readBox(media, 'initial portrait media');
  const initialPreviewBox = await readBox(preview, 'initial vertical portrait preview');
  const initialRailBox = await readBox(rail, 'initial portrait rail');
  const initialThumbBox = await readBox(
    rail.locator('.c-portrait-switch__thumb'),
    'initial portrait thumb',
  );
  const initialContentHeight = initialModalBox.height - initialMediaBox.height;
  const initialRailRightInset = right(initialMediaBox) - right(initialRailBox);
  const initialThumbTop = initialThumbBox.y - initialRailBox.y;

  const samplesPromise = page.evaluate(() => new Promise<PortraitTransitionSample[]>((resolve) => {
    const samples: PortraitTransitionSample[] = [];
    const startedAt = performance.now();
    const sample = (now: number) => {
      const modal = document.querySelector<HTMLElement>('.c-character-modal');
      const mediaRegion = document.querySelector<HTMLElement>('.c-character-modal__media');
      const portraitPreview = document.querySelector<HTMLElement>('.c-modal-portrait-preview--vertical');
      const portraitRail = document.querySelector<HTMLElement>('.c-character-modal__portrait-index-switch');
      const portraitThumb = portraitRail?.querySelector<HTMLElement>('.c-portrait-switch__thumb');
      if (!modal || !mediaRegion || !portraitPreview || !portraitRail || !portraitThumb) {
        throw new Error('Missing portrait transition geometry');
      }

      const modalBox = modal.getBoundingClientRect();
      const mediaBox = mediaRegion.getBoundingClientRect();
      const previewBox = portraitPreview.getBoundingClientRect();
      const railBox = portraitRail.getBoundingClientRect();
      const thumbBox = portraitThumb.getBoundingClientRect();
      samples.push({
        elapsed: now - startedAt,
        modalHeight: modalBox.height,
        modalY: modalBox.y,
        mediaHeight: mediaBox.height,
        mediaRight: mediaBox.right,
        previewHeight: previewBox.height,
        railHeight: railBox.height,
        railRight: railBox.right,
        thumbTop: thumbBox.top - railBox.top,
      });

      if (now - startedAt < 600) {
        requestAnimationFrame(sample);
      } else {
        resolve(samples);
      }
    };
    requestAnimationFrame(sample);
  }));
  await thirdPortrait.click();
  await expect(thirdPortrait).toHaveAttribute('aria-pressed', 'true');
  const samples = await samplesPromise;
  const finalSample = samples.at(-1)!;
  const heightDirection = Math.sign(finalSample.modalHeight - initialModalBox.height);
  const previewHeightDirection = Math.sign(
    finalSample.previewHeight - initialPreviewBox.height,
  );
  const previewHeightRange = finalSample.previewHeight - initialPreviewBox.height;
  const thumbTravel = finalSample.thumbTop - initialThumbTop;

  expect(Math.abs(finalSample.modalHeight - initialModalBox.height)).toBeGreaterThan(20);
  expect(Math.abs(finalSample.mediaHeight - initialMediaBox.height)).toBeGreaterThan(20);
  expect(Math.abs(previewHeightRange)).toBeGreaterThan(20);
  expect(Math.abs(thumbTravel)).toBeGreaterThan(5);
  for (const [index, sample] of samples.entries()) {
    expect(Math.abs(sample.modalHeight - sample.mediaHeight - initialContentHeight)).toBeLessThanOrEqual(GEOMETRY_TOLERANCE);
    expect(Math.abs(sample.mediaRight - sample.railRight - initialRailRightInset)).toBeLessThanOrEqual(GEOMETRY_TOLERANCE);
    expect(sample.railHeight).toBeGreaterThan(0);
    const mediaProgress = normalizedProgress(
      sample.mediaHeight,
      initialMediaBox.height,
      finalSample.mediaHeight,
    );
    const previewProgress = normalizedProgress(
      sample.previewHeight,
      initialPreviewBox.height,
      finalSample.previewHeight,
    );
    expect(Math.abs(mediaProgress - previewProgress)).toBeLessThanOrEqual(0.08);
    if (index > 0) {
      const heightDelta = sample.modalHeight - samples[index - 1]!.modalHeight;
      const positionDelta = sample.modalY - samples[index - 1]!.modalY;
      const previewHeightDelta = sample.previewHeight - samples[index - 1]!.previewHeight;
      expect(heightDelta * heightDirection).toBeGreaterThanOrEqual(-GEOMETRY_TOLERANCE);
      expect(positionDelta * -heightDirection).toBeGreaterThanOrEqual(-GEOMETRY_TOLERANCE);
      expect(previewHeightDelta * previewHeightDirection).toBeGreaterThanOrEqual(-GEOMETRY_TOLERANCE);
    }
  }

  const settledThumbSample = samples.find((sample) => sample.elapsed >= 310);
  expect(settledThumbSample).toBeDefined();
  expect(Math.abs(settledThumbSample!.thumbTop - finalSample.thumbTop)).toBeLessThanOrEqual(0.25);

  await expect(rail).toBeVisible();
});

test('wide modal stays inside the viewport while browser height shrinks', async ({ page }) => {
  const dialog = await openTargetModal(page, { width: 1200, height: 800 });
  const initialBox = await readBox(dialog, 'initial wide modal frame');
  expect(bottom(initialBox)).toBeLessThanOrEqual(800 + GEOMETRY_TOLERANCE);

  const samplesPromise = page.evaluate(() => new Promise<ViewportResizeSample[]>((resolve) => {
    const samples: ViewportResizeSample[] = [];
    const startedAt = performance.now();
    const sample = (now: number) => {
      const modal = document.querySelector<HTMLElement>('.c-character-modal');
      if (!modal) throw new Error('Missing wide modal geometry');
      samples.push({
        modalBottom: modal.getBoundingClientRect().bottom,
        viewportHeight: window.innerHeight,
      });

      if (now - startedAt < 500) {
        requestAnimationFrame(sample);
      } else {
        resolve(samples);
      }
    };
    requestAnimationFrame(sample);
  }));
  await page.setViewportSize({ width: 1200, height: 600 });
  const resizedSamples = (await samplesPromise).filter(
    (sample) => sample.viewportHeight === 600,
  );

  expect(resizedSamples.length).toBeGreaterThan(0);
  for (const sample of resizedSamples) {
    expect(sample.modalBottom).toBeLessThanOrEqual(
      sample.viewportHeight + GEOMETRY_TOLERANCE,
    );
  }
});

test('mobile portrait rail stays vertical at the media edge in both modal states', async ({ page }) => {
  const dialog = await openTargetModal(page);

  await expectVerticalRailGeometry(dialog);

  const media = dialog.locator('.c-character-modal__media');
  const rail = dialog.locator('.c-character-modal__portrait-index-switch');
  const digit = rail.locator('.c-portrait-switch__button').first();
  const thumb = rail.locator('.c-portrait-switch__thumb');
  const thirdPortrait = rail.getByRole('button', { name: '第 3 张立绘' });
  await thirdPortrait.click();
  await expect(thirdPortrait).toHaveAttribute('aria-pressed', 'true');
  await expect(dialog.locator('.c-modal-portrait-preview--vertical')).toHaveCount(0, {
    timeout: 2_000,
  });
  const [initialMediaBox, initialRailBox, initialDigitBox, initialThumbBox] = await Promise.all([
    readBox(media, 'expanded portrait media'),
    readBox(rail, 'expanded portrait rail'),
    readBox(digit, 'expanded portrait digit'),
    readBox(thumb, 'expanded portrait thumb'),
  ]);
  const samplesPromise = page.evaluate(() => new Promise<RailResizeSample[]>((resolve) => {
    const samples: RailResizeSample[] = [];
    const startedAt = performance.now();
    const sample = (now: number) => {
      const mediaRegion = document.querySelector<HTMLElement>('.c-character-modal__media');
      const portraitRail = document.querySelector<HTMLElement>(
        '.c-character-modal__portrait-index-switch',
      );
      const portraitDigit = portraitRail?.querySelector<HTMLElement>('.c-portrait-switch__button');
      const portraitThumb = portraitRail?.querySelector<HTMLElement>('.c-portrait-switch__thumb');
      if (!mediaRegion || !portraitRail || !portraitDigit || !portraitThumb) {
        throw new Error('Missing portrait rail resize geometry');
      }

      samples.push({
        digitSize: portraitDigit.getBoundingClientRect().height,
        mediaHeight: mediaRegion.getBoundingClientRect().height,
        railHeight: portraitRail.getBoundingClientRect().height,
        thumbSize: portraitThumb.getBoundingClientRect().height,
        thumbTop: portraitThumb.getBoundingClientRect().top
          - portraitRail.getBoundingClientRect().top,
      });
      if (now - startedAt < 1_000) {
        requestAnimationFrame(sample);
      } else {
        resolve(samples);
      }
    };
    requestAnimationFrame(sample);
  }));
  await page.getByRole('button', { name: '展开详情' }).dispatchEvent('click');
  await expect(dialog).toHaveClass(/is-collapsed/);
  const content = dialog.locator('.c-character-modal__content');
  await expect(content).toHaveClass(/is-transitioning/);
  const resizeSamples = await samplesPromise;
  await expect(content).not.toHaveClass(/is-transitioning/);
  const finalSample = resizeSamples.at(-1)!;

  expect(Math.abs(finalSample.mediaHeight - initialMediaBox.height)).toBeGreaterThan(20);
  expect(Math.abs(finalSample.railHeight - initialRailBox.height)).toBeGreaterThan(20);
  expect(Math.abs(finalSample.digitSize - initialDigitBox.height)).toBeGreaterThan(5);
  expect(Math.abs(finalSample.thumbSize - initialThumbBox.height)).toBeGreaterThan(5);
  const initialThumbTop = initialThumbBox.y - initialRailBox.y;
  expect(Math.abs(finalSample.thumbTop - initialThumbTop)).toBeGreaterThan(5);
  for (const sample of resizeSamples) {
    const mediaProgress = normalizedProgress(
      sample.mediaHeight,
      initialMediaBox.height,
      finalSample.mediaHeight,
    );
    const railProgress = normalizedProgress(
      sample.railHeight,
      initialRailBox.height,
      finalSample.railHeight,
    );
    const digitProgress = normalizedProgress(
      sample.digitSize,
      initialDigitBox.height,
      finalSample.digitSize,
    );
    const thumbProgress = normalizedProgress(
      sample.thumbSize,
      initialThumbBox.height,
      finalSample.thumbSize,
    );
    const thumbTopProgress = normalizedProgress(
      sample.thumbTop,
      initialThumbTop,
      finalSample.thumbTop,
    );
    expect(Math.abs(mediaProgress - railProgress)).toBeLessThanOrEqual(0.12);
    expect(Math.abs(mediaProgress - digitProgress)).toBeLessThanOrEqual(0.12);
    expect(Math.abs(mediaProgress - thumbProgress)).toBeLessThanOrEqual(0.12);
    expect(Math.abs(mediaProgress - thumbTopProgress)).toBeLessThanOrEqual(0.12);
  }

  await expectVerticalRailGeometry(dialog);
  await expectVerticalTouchDrag(page, dialog, 2);
});

test('mobile portrait geometry snaps as one reduced-motion state', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const dialog = await openTargetModal(page);
  const rail = dialog.locator('.c-character-modal__portrait-index-switch');
  await rail.getByRole('button', { name: '第 3 张立绘' }).dispatchEvent(
    'pointerover',
    { pointerType: 'mouse' },
  );
  const preview = dialog.locator('.c-modal-portrait-preview--vertical');
  await expect(preview).toBeVisible();
  await page.waitForTimeout(500);

  const initialMediaBox = await readBox(
    dialog.locator('.c-character-modal__media'),
    'reduced-motion portrait media',
  );
  const samplesPromise = page.evaluate(
    () => new Promise<ReducedMotionResizeSample[]>((resolve) => {
      const samples: ReducedMotionResizeSample[] = [];
      const startedAt = performance.now();
      const sample = (now: number) => {
        const media = document.querySelector<HTMLElement>('.c-character-modal__media');
        const previewRoot = document.querySelector<HTMLElement>(
          '.c-modal-portrait-preview--vertical',
        );
        const track = previewRoot?.querySelector<HTMLElement>(
          '.c-modal-portrait-preview__track',
        );
        const items = previewRoot?.querySelectorAll<HTMLElement>(
          '.c-modal-portrait-preview__item',
        );
        const firstItem = items?.item(0);
        const secondItem = items?.item(1);
        if (!media || !previewRoot || !track || !firstItem || !secondItem) {
          throw new Error('Missing reduced-motion portrait geometry');
        }

        const previewStyle = getComputedStyle(previewRoot);
        const trackStyle = getComputedStyle(track);
        const firstItemStyle = getComputedStyle(firstItem);
        const secondItemStyle = getComputedStyle(secondItem);
        samples.push({
          itemMarginTop: Number.parseFloat(secondItemStyle.marginTop),
          itemWidth: Number.parseFloat(firstItemStyle.width),
          mediaHeight: media.getBoundingClientRect().height,
          previewHeight: Number.parseFloat(previewStyle.height),
          trackWidth: Number.parseFloat(trackStyle.width),
        });
        if (now - startedAt < 160) {
          requestAnimationFrame(sample);
        } else {
          resolve(samples);
        }
      };
      requestAnimationFrame(sample);
    }),
  );
  await page.getByRole('button', { name: '展开详情' }).dispatchEvent('click');
  const samples = await samplesPromise;
  const finalSample = samples.at(-1)!;
  expect(Math.abs(finalSample.mediaHeight - initialMediaBox.height)).toBeGreaterThan(20);
  const mediaSettledIndex = samples.findIndex(
    (sample) => Math.abs(sample.mediaHeight - finalSample.mediaHeight) <= GEOMETRY_TOLERANCE,
  );
  expect(mediaSettledIndex).toBeGreaterThanOrEqual(0);
  const synchronizedSample = samples[mediaSettledIndex]!;
  expect(
    Math.abs(synchronizedSample.previewHeight - finalSample.previewHeight),
  ).toBeLessThanOrEqual(GEOMETRY_TOLERANCE);
  expect(
    Math.abs(synchronizedSample.trackWidth - finalSample.trackWidth),
  ).toBeLessThanOrEqual(GEOMETRY_TOLERANCE);
  expect(
    Math.abs(synchronizedSample.itemWidth - finalSample.itemWidth),
  ).toBeLessThanOrEqual(GEOMETRY_TOLERANCE);
  expect(
    Math.abs(synchronizedSample.itemMarginTop - finalSample.itemMarginTop),
  ).toBeLessThanOrEqual(GEOMETRY_TOLERANCE);
});

test('mobile taps briefly preview the tapped portrait and the variant stack', async ({ page }) => {
  const dialog = await openTargetModal(page);
  const rail = dialog.locator('.c-character-modal__portrait-index-switch');
  const digits = rail.getByRole('button', { name: /^第 \d+ 张立绘$/ });
  const variant = dialog.locator('.c-character-modal__portrait-variant-switch');
  const preview = dialog.locator('.c-modal-portrait-preview');
  const session = await page.context().newCDPSession(page);

  const tap = async (locator: Locator) => {
    const box = await readBox(locator, 'tap target');
    await session.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [{ x: box.x + box.width / 2, y: box.y + box.height / 2 }],
    });
    await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  };

  try {
    // Tapping a different digit shows the vertical preview and commits, then
    // auto-dismisses within the tap-preview window.
    await tap(digits.nth(3));
    await expect(digits.nth(3)).toHaveAttribute('aria-pressed', 'true');
    await expect(preview).toHaveClass(/c-modal-portrait-preview--vertical/);
    await expect(preview.locator('[data-active="true"]')).toBeVisible();
    await expect(preview).toHaveCount(0, { timeout: 2_000 });

    // Tapping the now-active digit commits nothing and shows no preview.
    await tap(digits.nth(3));
    await page.waitForTimeout(300);
    await expect(preview).toHaveCount(0);

    // Tapping the variant switch previews the target group's stack through
    // the commit and auto-dismisses.
    await tap(variant);
    await expect(preview).toHaveAttribute('data-presentation', 'stack');
    await expect(preview.locator('[data-active="true"]')).toBeVisible();
    // The stack grid must center on the media axis; the two-card fan keeps
    // the active card within ~0.625rem of the center by design.
    const mediaBox = await readBox(dialog.locator('.c-character-modal__media'), 'portrait media');
    const activeCardBox = await readBox(
      preview.locator('[data-active="true"]'),
      'active stack card',
    );
    expect(
      Math.abs(
        (activeCardBox.x + activeCardBox.width / 2)
        - (mediaBox.x + mediaBox.width / 2),
      ),
    ).toBeLessThanOrEqual(16);
    await expect(preview).toHaveCount(0, { timeout: 2_000 });
  } finally {
    await session.detach();
  }
});
