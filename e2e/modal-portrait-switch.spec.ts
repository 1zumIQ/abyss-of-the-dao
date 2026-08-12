import { expect, test, type Locator, type Page } from '@playwright/test';

type Box = NonNullable<Awaited<ReturnType<Locator['boundingBox']>>>;

type PortraitTransitionSample = {
  modalHeight: number;
  modalY: number;
  mediaHeight: number;
  mediaRight: number;
  railHeight: number;
  railRight: number;
};

type VerticalPreviewTransitionSample = {
  mediaHeight: number;
  mediaTop: number;
  mediaBottom: number;
  previewHeight: number;
  previewTop: number;
  previewBottom: number;
};

const TARGET_NAME = '李铭';
const GEOMETRY_TOLERANCE = 1;

async function openTargetModal(page: Page): Promise<Locator> {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/v53');
  await page.getByRole('button', { name: '搜索人物' }).click();
  await page.getByRole('searchbox', { name: '搜索人物' }).fill(TARGET_NAME);
  await page.waitForURL(`**/v53?q=${encodeURIComponent(TARGET_NAME)}`);

  const card = page.getByTestId(`character-card-${TARGET_NAME}`);
  await expect(card).toBeVisible();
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

async function expectVerticalTouchDrag(page: Page, dialog: Locator) {
  const rail = dialog.locator('.c-character-modal__portrait-index-switch');
  const digits = rail.getByRole('button', { name: /^第 \d+ 张立绘$/ });
  const startBox = await readBox(digits.first(), 'first portrait index');
  const targetBox = await readBox(digits.nth(3), 'fourth portrait index');
  const preview = dialog.locator('.c-modal-portrait-preview--vertical');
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
    await expect(rail.locator('.c-portrait-switch__thumb')).toHaveAttribute(
      'style',
      /translateY/,
    );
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
  await expect(digits.nth(3)).toHaveAttribute('aria-pressed', 'true');
}

test('mobile modal follows portrait media through stable normal flow', async ({ page }) => {
  const dialog = await openTargetModal(page);
  const media = dialog.locator('.c-character-modal__media');
  const rail = dialog.locator('.c-character-modal__portrait-index-switch');
  const thirdPortrait = rail.getByRole('button', { name: '第 3 张立绘' });
  const initialModalBox = await readBox(dialog, 'initial modal frame');
  const initialMediaBox = await readBox(media, 'initial portrait media');
  const initialRailBox = await readBox(rail, 'initial portrait rail');
  const initialContentHeight = initialModalBox.height - initialMediaBox.height;
  const initialRailRightInset = right(initialMediaBox) - right(initialRailBox);

  const samplesPromise = page.evaluate(() => new Promise<PortraitTransitionSample[]>((resolve) => {
    const samples: PortraitTransitionSample[] = [];
    const startedAt = performance.now();
    const sample = (now: number) => {
      const modal = document.querySelector<HTMLElement>('.c-character-modal');
      const mediaRegion = document.querySelector<HTMLElement>('.c-character-modal__media');
      const portraitRail = document.querySelector<HTMLElement>('.c-character-modal__portrait-index-switch');
      if (!modal || !mediaRegion || !portraitRail) throw new Error('Missing portrait transition geometry');

      const modalBox = modal.getBoundingClientRect();
      const mediaBox = mediaRegion.getBoundingClientRect();
      const railBox = portraitRail.getBoundingClientRect();
      samples.push({
        modalHeight: modalBox.height,
        modalY: modalBox.y,
        mediaHeight: mediaBox.height,
        mediaRight: mediaBox.right,
        railHeight: railBox.height,
        railRight: railBox.right,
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

  expect(Math.abs(finalSample.modalHeight - initialModalBox.height)).toBeGreaterThan(20);
  expect(Math.abs(finalSample.mediaHeight - initialMediaBox.height)).toBeGreaterThan(20);
  for (const [index, sample] of samples.entries()) {
    expect(Math.abs(sample.modalHeight - sample.mediaHeight - initialContentHeight)).toBeLessThanOrEqual(GEOMETRY_TOLERANCE);
    expect(Math.abs(sample.mediaRight - sample.railRight - initialRailRightInset)).toBeLessThanOrEqual(GEOMETRY_TOLERANCE);
    expect(sample.railHeight).toBeGreaterThan(0);
    if (index > 0) {
      const heightDelta = sample.modalHeight - samples[index - 1]!.modalHeight;
      const positionDelta = sample.modalY - samples[index - 1]!.modalY;
      expect(heightDelta * heightDirection).toBeGreaterThanOrEqual(-GEOMETRY_TOLERANCE);
      expect(positionDelta * -heightDirection).toBeGreaterThanOrEqual(-GEOMETRY_TOLERANCE);
    }
  }

  await expect(rail).toBeVisible();
});

test('vertical portrait preview follows the shrinking media boundary without counter-motion', async ({ page }) => {
  const dialog = await openTargetModal(page);
  const rail = dialog.locator('.c-character-modal__portrait-index-switch');
  const digits = rail.getByRole('button', { name: /^第 \d+ 张立绘$/ });
  const preview = dialog.locator('.c-modal-portrait-preview--vertical');
  const thirdPortrait = digits.nth(2);

  await thirdPortrait.click();
  await expect(thirdPortrait).toHaveAttribute('aria-pressed', 'true');
  await page.waitForTimeout(600);
  await expect(preview).toHaveCount(0, { timeout: 2_000 });

  const firstPortrait = digits.first();
  const samplesPromise = page.evaluate(() => new Promise<VerticalPreviewTransitionSample[]>((resolve) => {
    const samples: VerticalPreviewTransitionSample[] = [];
    const startedAt = performance.now();
    const sample = (now: number) => {
      const mediaRegion = document.querySelector<HTMLElement>('.c-character-modal__media');
      const verticalPreview = document.querySelector<HTMLElement>('.c-modal-portrait-preview--vertical');
      if (!mediaRegion) throw new Error('Missing portrait media geometry');

      if (verticalPreview) {
        const mediaBox = mediaRegion.getBoundingClientRect();
        const previewBox = verticalPreview.getBoundingClientRect();
        samples.push({
          mediaHeight: mediaBox.height,
          mediaTop: mediaBox.top,
          mediaBottom: mediaBox.bottom,
          previewHeight: previewBox.height,
          previewTop: previewBox.top,
          previewBottom: previewBox.bottom,
        });
      }

      if (now - startedAt < 600) requestAnimationFrame(sample);
      else resolve(samples);
    };
    requestAnimationFrame(sample);
  }));

  await firstPortrait.tap();
  const samples = await samplesPromise;
  expect(samples.length).toBeGreaterThan(2);
  expect(samples.at(-1)!.mediaHeight).toBeLessThan(samples[0]!.mediaHeight - 20);

  for (const [index, sample] of samples.entries()) {
    expect(sample.previewTop).toBeGreaterThanOrEqual(sample.mediaTop - GEOMETRY_TOLERANCE);
    expect(sample.previewBottom).toBeLessThanOrEqual(sample.mediaBottom + GEOMETRY_TOLERANCE);
    if (index === 0) continue;

    const previous = samples[index - 1]!;
    const mediaDelta = sample.mediaHeight - previous.mediaHeight;
    const previewDelta = sample.previewHeight - previous.previewHeight;
    if (mediaDelta < -GEOMETRY_TOLERANCE) {
      expect(previewDelta).toBeLessThanOrEqual(GEOMETRY_TOLERANCE);
    }
  }
});

test('mobile portrait rail stays vertical at the media edge in both modal states', async ({ page }) => {
  const dialog = await openTargetModal(page);

  await expectVerticalRailGeometry(dialog);
  await expectVerticalTouchDrag(page, dialog);

  await page.getByRole('button', { name: '展开详情' }).click();
  await expect(dialog).toHaveClass(/is-collapsed/);
  const content = dialog.locator('.c-character-modal__content');
  await expect(content).toHaveClass(/is-transitioning/);
  await expect(content).not.toHaveClass(/is-transitioning/);

  await expectVerticalRailGeometry(dialog);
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
