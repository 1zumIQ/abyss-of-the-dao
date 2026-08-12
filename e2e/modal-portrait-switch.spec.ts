import { expect, test, type Locator, type Page } from '@playwright/test';

type Box = NonNullable<Awaited<ReturnType<Locator['boundingBox']>>>;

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

test('mobile modal frame stays stable while portrait aspect ratios change', async ({ page }) => {
  const dialog = await openTargetModal(page);
  const media = dialog.locator('.c-character-modal__media');
  const rail = dialog.locator('.c-character-modal__portrait-index-switch');
  const thirdPortrait = rail.getByRole('button', { name: '第 3 张立绘' });
  const initialModalBox = await readBox(dialog, 'initial modal frame');
  const initialMediaBox = await readBox(media, 'initial portrait media');

  await thirdPortrait.click();
  await expect(thirdPortrait).toHaveAttribute('aria-pressed', 'true');
  let switchedMediaBox = initialMediaBox;
  for (const delay of [100, 150, 250]) {
    await page.waitForTimeout(delay);
    const animatedModalBox = await readBox(dialog, 'animated modal frame');
    switchedMediaBox = await readBox(media, 'animated portrait media');
    expect(Math.abs(animatedModalBox.y - initialModalBox.y)).toBeLessThanOrEqual(GEOMETRY_TOLERANCE);
    expect(Math.abs(animatedModalBox.height - initialModalBox.height)).toBeLessThanOrEqual(GEOMETRY_TOLERANCE);
  }

  expect(Math.abs(switchedMediaBox.height - initialMediaBox.height)).toBeGreaterThan(20);
  await expect(rail).toBeVisible();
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
