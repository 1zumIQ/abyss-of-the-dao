import { expect, test, type Locator, type Page } from '@playwright/test';
import sharp from 'sharp';
import { WORKSHOP_DYMOD_LIMITS } from '@daoyuan/domain/dymod/contracts';
import { translate, type MessageParameters } from '@daoyuan/i18n/core';
import { modalMessages } from '@daoyuan/modal/messages';
import { startModalLayoutServer } from './fixtures/modal-layout-server';
import { nextFrames } from './fixtures/settle';

type Box = NonNullable<Awaited<ReturnType<Locator['boundingBox']>>>;
type Input = 'touch' | 'mouse';

const t = (key: keyof typeof modalMessages.en, parameters?: MessageParameters) => (
  translate(modalMessages, 'en', key, parameters)
);
const NAME = 'Portrait set';
/** The largest set one theme of a release may carry. */
const LARGE_SET = WORKSHOP_DYMOD_LIMITS.imageCount;
const SMALL_SET = 6;
const layouts = [
  {
    name: 'phone',
    viewport: { width: 390, height: 844 },
    resized: { width: 390, height: 640 },
    input: 'touch',
  },
  {
    name: 'desktop',
    viewport: { width: 1_024, height: 768 },
    // Crossing into the phone layout turns the rail onto the block axis.
    resized: { width: 600, height: 800 },
    input: 'mouse',
  },
] as const;

let fixture: Awaited<ReturnType<typeof startModalLayoutServer>>;
let runtimeErrors: string[] = [];

test.beforeAll(async () => { fixture = await startModalLayoutServer(); });
test.afterAll(async () => { await fixture?.close(); });
test.beforeEach(async ({ page }) => {
  runtimeErrors = [];
  page.on('pageerror', (error) => runtimeErrors.push(error.message));
});
test.afterEach(() => {
  expect(runtimeErrors, 'the portrait controls run without browser errors').toEqual([]);
});

async function openPortraitSet(page: Page, viewport: { width: number; height: number }, portraits: number) {
  await page.setViewportSize(viewport);
  await page.route('https://modal-layout.example/**', async (route) => {
    const match = /\/(\d+)x(\d+)-/.exec(route.request().url());
    if (!match) return route.abort();
    const body = await sharp({ create: {
      width: Number(match[1]), height: Number(match[2]), channels: 3, background: '#a9bdad',
    } }).webp().toBuffer();
    await route.fulfill({ contentType: 'image/webp', body });
  });
  const query = new URLSearchParams({ name: NAME, kind: 'character', portraits: String(portraits) });
  await page.goto(`${fixture.origin}/?${query}`);
  const dialog = page.getByRole('dialog', { name: NAME, exact: true });
  await expect(dialog).toBeVisible();
  const group = dialog.getByRole('group', { name: t('switchImage', { kind: t('portrait') }) });
  // The named dialog is visible from its optimistic surface on; the controls
  // arrive with the loaded entry.
  await expect(group).toBeVisible();
  return group;
}

function numbered(group: Locator, index: number): Locator {
  return group.getByRole('button', {
    name: t('numberedImage', { kind: t('portrait'), index }),
    exact: true,
  });
}

async function readBox(locator: Locator): Promise<Box> {
  const box = await locator.boundingBox();
  expect(box, 'the control is laid out').not.toBeNull();
  return box!;
}

function expectContained(inner: Box, outer: Box) {
  expect(inner.x).toBeGreaterThanOrEqual(outer.x - 1);
  expect(inner.y).toBeGreaterThanOrEqual(outer.y - 1);
  expect(inner.x + inner.width).toBeLessThanOrEqual(outer.x + outer.width + 1);
  expect(inner.y + inner.height).toBeLessThanOrEqual(outer.y + outer.height + 1);
}

/** The control is fully painted inside its switch, not clipped by the rail. */
async function expectShownInSwitch(control: Locator, group: Locator) {
  await expect(control).toBeInViewport({ ratio: 1 });
  expectContained(await readBox(control), await readBox(group));
}

async function press(input: Input, control: Locator) {
  if (input === 'touch') await control.tap();
  else await control.click();
}

/** Activates what is painted at the control's centre, without scrolling anything first. */
async function pressAtPoint(page: Page, input: Input, control: Locator) {
  const box = await readBox(control);
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  if (input === 'touch') await page.touchscreen.tap(x, y);
  else await page.mouse.click(x, y);
}

/** Pages forward with the visible step control until the target is fully shown. */
async function stepUntilShown(input: Input, group: Locator, target: Locator) {
  const later = group.getByRole('button', { name: t('showLaterNumbers'), exact: true });
  await expect(async () => {
    await press(input, later);
    await expect(target).toBeInViewport({ ratio: 1, timeout: 750 });
  }).toPass({ intervals: [0], timeout: 20_000 });
}

for (const layout of layouts) {
  test(`the last control of the largest set is paged into view and selected by a ${layout.input} at ${layout.name} width`, async ({ page }) => {
    const group = await openPortraitSet(page, layout.viewport, LARGE_SET);
    const last = numbered(group, LARGE_SET);
    await expect(last).not.toBeInViewport();

    // Check paging at the start, then focus a control one switch length from
    // the end so the final pages still require the real step buttons.
    const first = numbered(group, 1);
    const later = group.getByRole('button', { name: t('showLaterNumbers'), exact: true });
    await press(layout.input, later);
    await expect(first).not.toBeInViewport();
    const box = await readBox(group);
    const size = await readBox(first);
    const pageSize = Math.ceil(Math.max(box.width / size.width, box.height / size.height));
    const nearEnd = numbered(group, LARGE_SET - pageSize);
    await nearEnd.focus();
    await expectShownInSwitch(nearEnd, group);
    await expect(last).not.toBeInViewport();
    await stepUntilShown(layout.input, group, last);
    await expectShownInSwitch(last, group);
    expect(await last.evaluate((button) => button.scrollWidth <= button.clientWidth)).toBe(true);
    await pressAtPoint(page, layout.input, last);

    await expect(last).toHaveAttribute('aria-pressed', 'true');
    // Selecting it resizes the media around the rail; the selection stays in sight.
    await expectShownInSwitch(last, group);
  });

  test(`the selected control stays in view when the viewport resizes from ${layout.name} width`, async ({ page }) => {
    const group = await openPortraitSet(page, layout.viewport, LARGE_SET);
    const last = numbered(group, LARGE_SET);
    await last.focus();
    await page.keyboard.press('Enter');
    await expect(last).toHaveAttribute('aria-pressed', 'true');
    await expectShownInSwitch(last, group);

    await page.setViewportSize(layout.resized);

    await expectShownInSwitch(last, group);
    await expect(last).toHaveAttribute('aria-pressed', 'true');
  });

  test(`every control of the largest set is reachable by keyboard at ${layout.name} width`, async ({ page }) => {
    const group = await openPortraitSet(page, layout.viewport, LARGE_SET);
    const last = numbered(group, LARGE_SET);
    await numbered(group, 1).focus();

    for (let index = 1; index < LARGE_SET; index += 1) await page.keyboard.press('Tab');

    await expect(last).toBeFocused();
    await expectShownInSwitch(last, group);
    await page.keyboard.press('Enter');
    await expect(last).toHaveAttribute('aria-pressed', 'true');
  });

  test(`a set that fits keeps its plain numbered controls at ${layout.name} width`, async ({ page }) => {
    const group = await openPortraitSet(page, layout.viewport, SMALL_SET);

    // Only the numbered controls: no earlier or later step joins them.
    await expect(group.getByRole('button')).toHaveCount(SMALL_SET);
    for (let index = 1; index <= SMALL_SET; index += 1) {
      await expectShownInSwitch(numbered(group, index), group);
    }
  });
}

test('a touch drag along a scrolling rail selects past its visible end and shows the selection', async ({ page }) => {
  const group = await openPortraitSet(page, layouts[0].viewport, LARGE_SET);
  const first = numbered(group, 1);
  const later = group.getByRole('button', { name: t('showLaterNumbers'), exact: true });
  const start = await readBox(first);
  const end = await readBox(later);
  const x = start.x + start.width / 2;
  const startY = start.y + start.height / 2;
  // Past the step at the rail's far end: further than any control on screen.
  const targetY = end.y + end.height * 2;

  const session = await page.context().newCDPSession(page);
  try {
    await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y: startY }] });
    await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: (startY + targetY) / 2 }] });
    await nextFrames(page);
    await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: targetY }] });
    await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  } finally {
    await session.detach();
  }

  const selected = group.getByRole('button', { pressed: true });
  await expect(first).toHaveAttribute('aria-pressed', 'false');
  await expectShownInSwitch(selected, group);
});

test('paging a horizontal rail never cuts a number at its ends', async ({ page }) => {
  const portraits = 15;
  const group = await openPortraitSet(page, layouts[1].viewport, portraits);
  const step = (key: 'showEarlierNumbers' | 'showLaterNumbers') => (
    group.getByRole('button', { name: t(key), exact: true })
  );
  const readCutNumbers = async () => {
    const earlier = await readBox(step('showEarlierNumbers'));
    const later = await readBox(step('showLaterNumbers'));
    const boxes = await Promise.all(Array.from({ length: portraits }, (_, index) => readBox(numbered(group, index + 1))));
    // A hidden number's blank edge may reach the pill's padding; its digits never do.
    const straddles = (box: Box, edge: number) => box.x < edge - 4 && box.x + box.width > edge + 4;
    return boxes.flatMap((box, index) => (
      straddles(box, earlier.x + earlier.width) || straddles(box, later.x) ? [index + 1] : []
    ));
  };

  await expect(numbered(group, portraits)).not.toBeInViewport();
  expect(await readCutNumbers()).toEqual([]);
  await stepUntilShown('mouse', group, numbered(group, portraits));
  await expect.poll(readCutNumbers).toEqual([]);
});

test('a browser without CSS round() still pages a horizontal rail to its last control', async ({ page }) => {
  await page.route('**/*.css*', async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, body: (await response.text()).replaceAll('round(', 'unsupported-round(') });
  });
  const portraits = 18;
  const group = await openPortraitSet(page, layouts[1].viewport, portraits);
  const last = numbered(group, portraits);

  await expect(last).not.toBeInViewport();
  await stepUntilShown('mouse', group, last);
  await expectShownInSwitch(last, group);
});

test('a mouse wheel over a horizontal rail scrolls it to the last control', async ({ page }) => {
  const group = await openPortraitSet(page, layouts[1].viewport, LARGE_SET);
  const last = numbered(group, LARGE_SET);
  const box = await readBox(numbered(group, 1));
  const distance = (await readBox(last)).x - box.x;
  await expect(last).not.toBeInViewport();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);

  // Chromium scales the wheel delta with the emulated device's pixel ratio.
  await expect(async () => {
    await page.mouse.wheel(0, distance);
    await expect(last).toBeInViewport({ ratio: 1, timeout: 500 });
  }).toPass({ intervals: [0], timeout: 10_000 });
  await expectShownInSwitch(last, group);
});
