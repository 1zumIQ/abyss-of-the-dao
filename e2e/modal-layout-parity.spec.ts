import { expect, test, type Locator, type Page } from '@playwright/test';
import sharp from 'sharp';
import { modalMessages } from '@daoyuan/modal/messages';
import { registryMessages } from '@daoyuan/registry/messages';
import { translate } from '@daoyuan/i18n/core';
import { settleAnimations } from '@daoyuan/config/testing/browser-geometry';
import { startModalLayoutServer } from './fixtures/modal-layout-server';
import { nextFrames, waitForSettledPage } from './fixtures/settle';
import { wikiGallery, wikiGalleryState } from './fixtures/app-copy';

type Box = NonNullable<Awaited<ReturnType<Locator['boundingBox']>>>;
/** Longer than the vertical cover's wheel-gesture idle period. */
const WHEEL_GESTURE_GAP_MS = 200;
let fixture: Awaited<ReturnType<typeof startModalLayoutServer>>;
let runtimeErrors: string[] = [];
let consoleMessages: string[] = [];

test.beforeAll(async () => { fixture = await startModalLayoutServer(); });
test.afterAll(async () => { await fixture?.close(); });
test.beforeEach(async ({ context }) => {
  runtimeErrors = [];
  consoleMessages = [];
  const observe = (page: Page) => {
    page.on('pageerror', (error) => runtimeErrors.push(error.message));
    page.on('console', (message) => {
      if (message.type() === 'error' || message.type() === 'warning') consoleMessages.push(message.text());
    });
  };
  context.pages().forEach(observe);
  context.on('page', observe);
});
test.afterEach(async ({}, testInfo) => {
  if (consoleMessages.length) await testInfo.attach('browser-console', {
    body: consoleMessages.join('\n'), contentType: 'text/plain',
  });
  expect(runtimeErrors, 'both real modal surfaces render without browser runtime errors').toEqual([]);
});

/** The control that shows one picture of several. */
const numbered = (kind: 'portrait' | 'image', index: number) => translate(modalMessages, 'en', 'numberedImage', { kind: modalMessages.en[kind], index });

async function openWiki(page: Page, name: string) {
  await page.goto('/v53');
  const button = page.getByRole('button', { name: wikiGallery('searchCharacters') });
  const search = page.getByRole('searchbox', { name: wikiGallery('searchCharacters') });
  await button.or(search).first().waitFor({ state: 'visible' });
  if (await button.isVisible()) await button.click();
  await search.fill(name);
  await page.waitForURL(`**/v53?q=${encodeURIComponent(name)}`);
  await page.getByRole('link', { name: wikiGalleryState('viewCharacterDetails', { p0: name }), exact: true }).click();
  const dialog = page.getByRole('dialog', { name, exact: true });
  await expect(dialog).toBeVisible();
  return dialog;
}

async function openWorkshop(page: Page, name: string, kind = 'character', options: {
  metadata?: boolean; elongated?: boolean; many?: boolean; shell?: boolean; variants?: boolean;
  stylesheet?: 'wiki' | 'workshop';
} = {}) {
  await page.route('https://modal-layout.example/**', async (route) => {
    const match = /\/(\d+)x(\d+)-/.exec(route.request().url());
    if (!match) return route.abort();
    const body = await sharp({ create: {
      width: Number(match[1]), height: Number(match[2]), channels: 3, background: '#a9bdad',
    } }).webp().toBuffer();
    await route.fulfill({ contentType: 'image/webp', body });
  });
  const query = new URLSearchParams({ name, kind });
  if (options.metadata) query.set('metadata', 'true');
  if (options.elongated) query.set('elongated', 'true');
  if (options.many) query.set('many', 'true');
  if (options.shell) query.set('shell', 'true');
  if (options.variants) query.set('variants', 'true');
  if (options.stylesheet) query.set('stylesheet', options.stylesheet);
  await page.goto(`${fixture.origin}/?${query}`);
  const dialog = page.getByRole('dialog', { name, exact: true });
  await expect(dialog).toBeVisible();
  return dialog;
}

async function expectPortraitPreviewPaint(dialog: Locator, visible: boolean) {
  await expect.poll(() => dialog.getByTestId('modal-portrait-preview').evaluateAll((elements) => (
    elements.some((element) => element.checkVisibility({ opacityProperty: true }))
  ))).toBe(visible);
}

test('a Wiki embed keeps the Workshop backdrop steady as the dialog takes focus', async ({ page }) => {
  const title = 'Embedded release entry';
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto(`${fixture.origin}/?frame-host&name=${encodeURIComponent(title)}`);
  await page.addStyleTag({
    // Keep the opener's keyboard focus ring below the sampled strip.
    content: 'html { background: linear-gradient(to right, red 50%, blue 50%); } body { background: transparent; padding-top: 2rem; }',
  });
  // Sample the same strip above the dialog before and after the frame takes over.
  const { width } = page.viewportSize()!;
  const backdrop = async () => {
    const strip = await page.screenshot({ clip: { x: 0, y: 0, width, height: 1 }, scale: 'css' });
    return sharp(strip).removeAlpha().raw().toBuffer();
  };
  let release!: () => void;
  const held = new Promise<void>((resolve) => { release = resolve; });
  await page.route((url) => url.searchParams.has('embedded'), async (route) => {
    await held;
    await route.continue();
  });
  const opener = page.getByRole('button', { name: title });
  await opener.press('Enter');
  await expect(page.getByRole('status')).toBeVisible();
  const loading = await backdrop();
  release();

  const dialog = page.getByTitle(title).contentFrame().getByRole('dialog', { name: title });
  await expect(dialog).toBeFocused();
  // Inspect the first painted state even when the test runner observed focus late.
  await dialog.evaluate((element) => {
    for (const animation of element.ownerDocument.getAnimations()) {
      animation.pause();
      animation.currentTime = 0;
    }
  });
  const pixels = await backdrop();
  expect(pixels.equals(loading), 'no second backdrop fade in the frame').toBe(true);
  const left = Math.floor(width / 4) * 3;
  const right = Math.floor(width * 3 / 4) * 3;
  expect(pixels[left]! - pixels[left + 2]!, 'red host background').toBeGreaterThan(100);
  expect(pixels[right + 2]! - pixels[right]!, 'blue host background').toBeGreaterThan(100);

  await page.keyboard.press('Escape');
  await expect(page.getByTitle(title)).toHaveCount(0);
  await expect(opener).toBeFocused();
});

test('a long Lore title stays still while the entry scrolls on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  const name = '沿北境雪岭远行的访客与江海诸国历年往来记事'.repeat(4);
  const dialog = await openWorkshop(page, name, 'text');
  const title = dialog.getByRole('heading', { name, exact: true });
  const titleScroll = await title.evaluate((heading) => {
    heading.scrollTop = heading.scrollHeight;
    return heading.scrollTop;
  });
  expect(titleScroll).toBe(0);

  const lastParagraph = dialog.getByText('第 35 段：沿山路前行，记录山川和人物的故事。', { exact: true });
  await lastParagraph.scrollIntoViewIfNeeded();
  await expect(lastParagraph).toBeInViewport({ ratio: 1 });
});

test('the Lore frame resizes continuously when reading opens or closes', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const dialog = await openWorkshop(page, 'Lore frame motion', 'lore');
  await settleAnimations(page);
  for (const key of ['readEntry', 'hideEntry'] as const) {
    const toggle = dialog.getByRole('button', { name: translate(modalMessages, 'en', key), exact: true });
    const { before, during, after } = await toggle.evaluate(async (button: HTMLButtonElement) => {
      const frame = button.closest('[role="dialog"]')!;
      const height = () => frame.getBoundingClientRect().height;
      const before = height();
      button.click();
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      const animations = frame.getAnimations();
      for (const animation of animations) {
        await animation.ready;
        animation.currentTime = Number(animation.effect!.getComputedTiming().endTime) / 2;
      }
      const during = height();
      await Promise.allSettled(animations.map((animation) => animation.finished));
      return { before, during, after: height() };
    });
    expect(during, `${key} renders a height between its resting states`).toBeGreaterThan(Math.min(before, after) + 1);
    expect(during).toBeLessThan(Math.max(before, after) - 1);
  }
});

test('portrait variants crossfade when the pointer moves between switches', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 844 });
  const dialog = await openWorkshop(page, 'Variant previews', 'character', { variants: true });
  const previews = dialog.getByTestId('modal-portrait-preview'); // Decorative and excluded from the accessibility tree.
  const switchFor = (key: 'useFemale' | 'useSpecial') => dialog.getByRole('switch', {
    name: translate(modalMessages, 'en', key),
  });
  const female = previews.locator('img[src$="-3.webp"]');
  const special = previews.locator('img[src$="-4.webp"]');
  await switchFor('useFemale').hover();
  await expect(female).toBeVisible();
  await settleAnimations(page);

  await dialog.evaluate((frame) => {
    frame.addEventListener('transitionrun', function pauseCrossfade() {
      const layers = [...frame.querySelectorAll('[data-testid="modal-portrait-preview"]')];
      if (layers.length !== 2) return;
      frame.removeEventListener('transitionrun', pauseCrossfade);
      for (const animation of layers.flatMap((layer) => layer.getAnimations())) {
        animation.pause();
        animation.currentTime = Number(animation.effect!.getComputedTiming().endTime) / 2;
      }
    });
  });
  await switchFor('useSpecial').hover();
  await expect(female).toBeVisible();
  await expect(special).toBeVisible();
  await expect.poll(() => previews.evaluateAll((layers) => layers.filter((layer) => {
    const opacity = Number(getComputedStyle(layer).opacity);
    return opacity > 0 && opacity < 1;
  }).length)).toBe(2);
  await previews.evaluateAll((layers) => {
    for (const animation of layers.flatMap((layer) => layer.getAnimations())) animation.play();
  });
  await expect(female).toHaveCount(0);
  await expectPortraitPreviewPaint(dialog, true);
});

async function geometry(dialog: Locator, name: string) {
  const image = dialog.getByRole('img', { name, exact: true });
  await expect.poll(() => image.evaluate((node: HTMLImageElement) => node.complete && node.naturalWidth > 0)).toBe(true);
  // Observe settled rendered geometry; this is not a copy of the CSS sizing rule.
  await settleAnimations(dialog.page());
  // A progressive renderer can replace its decoded thumbnail with the original
  // at animation completion. Wait for the currently accessible layer as well.
  await expect.poll(() => image.evaluate((node: HTMLImageElement) => node.complete && node.naturalWidth > 0)).toBe(true);
  return {
    frame: (await dialog.boundingBox())!,
    media: (await dialog.getByRole('button', { name: translate(modalMessages, 'en', 'previewLarge', { name }) }).boundingBox())!,
    pixels: await image.evaluate((node: HTMLImageElement) => {
      const box = node.getBoundingClientRect();
      const fit = getComputedStyle(node).objectFit;
      if (fit === 'fill') return { width: box.width, height: box.height };
      const scale = (fit === 'cover' ? Math.max : Math.min)(box.width / node.naturalWidth, box.height / node.naturalHeight);
      return { width: node.naturalWidth * scale, height: node.naturalHeight * scale };
    }),
  };
}

function inside(box: Box, viewport: { width: number; height: number }) {
  expect(box.x).toBeGreaterThanOrEqual(-1);
  expect(box.y).toBeGreaterThanOrEqual(-1);
  expect(box.x + box.width).toBeLessThanOrEqual(viewport.width + 1);
  expect(box.y + box.height).toBeLessThanOrEqual(viewport.height + 1);
}

test('fullscreen preview preserves portrait proportions when height is constrained', async ({ page }) => {
  const viewport = { width: 1440, height: 900 };
  await page.setViewportSize(viewport);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const name = 'Image preview';
  const dialog = await openWorkshop(page, name, 'character');
  await dialog.getByRole('button', { name: translate(modalMessages, 'en', 'previewLarge', { name }) }).click();
  const image = page.getByRole('dialog', { name: translate(modalMessages, 'en', 'imagePreview', { name }) }).getByRole('img', { name, exact: true });
  await expect(image).toBeVisible();
  const dimensions = await image.evaluate(async (element: HTMLImageElement) => {
    await element.decode();
    return { width: element.naturalWidth, height: element.naturalHeight };
  });
  const bounds = await image.boundingBox();
  if (!bounds) throw new Error('Preview image has no visible bounds');
  expect(bounds.width / bounds.height).toBeCloseTo(dimensions.width / dimensions.height, 2);
  inside(bounds, viewport);
});

test('sparse mobile summary ends near its visible title and action', async ({ page }, testInfo) => {
  const viewport = { width: 390, height: 844 };
  await page.setViewportSize(viewport);
  const name = '霖仙怡';
  const dialog = await openWorkshop(page, name);
  const { frame } = await geometry(dialog, name);
  const title = (await dialog.getByRole('heading', { name, exact: true }).boundingBox())!;
  const action = (await dialog.getByRole('button', { name: registryMessages.en.expand_entry_content }).boundingBox())!;
  const trailingSpace = frame.y + frame.height - Math.max(title.y + title.height, action.y + action.height);
  const visibleRowHeight = Math.max(title.height, action.height);
  await testInfo.attach('summary-spacing', {
    body: JSON.stringify({ frame, title, action, trailingSpace, visibleRowHeight }, null, 2), contentType: 'application/json',
  });
  expect(trailingSpace, 'space below the summary is no taller than its visible content row').toBeLessThanOrEqual(visibleRowHeight);
  inside(frame, viewport);
});

for (const viewport of [{ width: 390, height: 844 }, { width: 390, height: 720 }, { width: 1280, height: 900 }]) {
  for (const portrait of [{ name: '霖仙怡', tall: false }, { name: '李铭', tall: true }]) {
    test(`character layout matches Wiki: ${portrait.name} at ${viewport.width}x${viewport.height}`, async ({ page, context }, testInfo) => {
      test.setTimeout(90_000);
      await page.setViewportSize(viewport);
      const wiki = await openWiki(page, portrait.name);
      if (portrait.tall) await wiki.getByRole('button', { name: numbered('portrait', 3) }).click();
      const baseline = await geometry(wiki, portrait.name);
      const workshopPage = await context.newPage();
      await workshopPage.setViewportSize(viewport);
      const workshop = await openWorkshop(workshopPage, portrait.name);
      if (portrait.tall) await workshop.getByRole('button', { name: numbered('portrait', 2) }).click();
      const actual = await geometry(workshop, portrait.name);
      await testInfo.attach('rendered-geometry', { body: JSON.stringify({ viewport, baseline, actual }, null, 2), contentType: 'application/json' });
      inside(baseline.frame, viewport);
      inside(actual.frame, viewport);
      if (viewport.width > 390 || (!portrait.tall && viewport.height === 844)) {
        expect(actual.frame.width, 'with available budget both apps share the frame width').toBeCloseTo(baseline.frame.width, 0);
        expect(actual.media.width, 'with available budget both apps share the media width').toBeCloseTo(baseline.media.width, 0);
        expect(actual.media.height, 'natural portrait size matches at equal media width').toBeCloseTo(baseline.media.height, 0);
        expect(actual.pixels.width).toBeCloseTo(baseline.pixels.width, 0);
      } else {
        expect(actual.frame.width, 'a sparse summary does not reserve the larger Wiki metadata budget').toBeGreaterThanOrEqual(baseline.frame.width - 1);
        expect(actual.media.height, 'less summary content leaves at least as much room for the image').toBeGreaterThanOrEqual(baseline.media.height - 1);
      }
      expect(actual.pixels.width, 'the entire portrait remains inside its stage').toBeLessThanOrEqual(actual.media.width + 1);
      expect(actual.pixels.height, 'the entire portrait remains inside its stage').toBeLessThanOrEqual(actual.media.height + 1);
      if (!portrait.tall && viewport.width === 390) {
        expect(Math.abs(actual.pixels.width - actual.media.width), 'ordinary portrait fills available width').toBeLessThanOrEqual(2);
      }
    });
  }

  for (const lore of [
    { name: '大周仙朝', path: '/embed/v53/lore/势力/77-大周仙朝', kind: 'lore' },
    { name: '化神期', path: '/embed/v53/lore/境界体系/102-化神期', kind: 'text' },
  ]) {
    test(`lore layout matches Wiki: ${lore.kind} at ${viewport.width}x${viewport.height}`, async ({ page, context }) => {
      test.setTimeout(90_000);
      await page.setViewportSize(viewport);
      await page.goto(lore.path);
      const wiki = page.getByRole('dialog', { name: lore.name, exact: true });
      await expect(wiki).toBeVisible();
      const workshopPage = await context.newPage();
      await workshopPage.setViewportSize(viewport);
      const workshop = await openWorkshop(workshopPage, lore.name, lore.kind);
      if (lore.kind === 'lore') {
        const baseline = await geometry(wiki, lore.name);
        const actual = await geometry(workshop, lore.name);
        expect(actual.frame.width).toBeCloseTo(baseline.frame.width, 0);
        expect(actual.media.width).toBeCloseTo(baseline.media.width, 0);
        expect(actual.media.height).toBeCloseTo(baseline.media.height, 0);
        await workshop.getByRole('button', { name: numbered('image', 2) }).click();
        await expect(workshop.getByRole('button', { name: numbered('image', 2) })).toHaveAttribute('aria-pressed', 'true');
        // Both surfaces draw the one Lore layout: the read toggle opens the body under the artwork strip.
        await expect(wiki.getByRole('button', { name: modalMessages.en.readEntry })).toBeVisible();
        await workshop.getByRole('button', { name: modalMessages.en.readEntry }).click();
      } else {
        // The Lore dialog rises in; compare the settled frames.
        await settleAnimations(page);
        await settleAnimations(workshopPage);
        const baseline = (await wiki.boundingBox())!;
        const actual = (await workshop.boundingBox())!;
        expect(actual.width).toBeCloseTo(baseline.width, 0);
        expect(actual.height).toBeCloseTo(baseline.height, 0);
        await expect(workshop.getByRole('button', { name: modalMessages.en.readEntry })).toHaveCount(0);
      }
      await expect(workshop.getByRole('heading', { name: '正文起点' })).toBeVisible();
      inside((await wiki.boundingBox())!, viewport);
      inside((await workshop.boundingBox())!, viewport);
      const lastParagraph = workshop.getByText('第 35 段：沿山路前行，记录山川和人物的故事。', { exact: true });
      await lastParagraph.scrollIntoViewIfNeeded();
      inside((await lastParagraph.boundingBox())!, viewport);
    });
  }
}

test('a short character entry without artwork fits its content and keeps its source action clear', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  const name = '铸魂之材与工匠';
  await page.goto(`${fixture.origin}/?${new URLSearchParams({ name, kind: 'plain-character', short: '1' })}`);
  const dialog = page.getByRole('dialog', { name, exact: true });
  const paragraph = dialog.getByText('这是可阅读的词条内容。', { exact: true });
  const detail = dialog.getByRole('link', {
    name: translate(registryMessages, 'en', 'view_this_version_in_workshop_opens_in_a_new_window'),
  });
  await expect(paragraph).toBeInViewport();
  const frame = (await dialog.boundingBox())!;
  const body = (await paragraph.boundingBox())!;
  const title = (await dialog.getByRole('heading', { name }).boundingBox())!;
  const link = (await detail.boundingBox())!;
  const spaceBelow = frame.y + frame.height - body.y - body.height;
  expect(spaceBelow).toBeLessThanOrEqual(body.y - frame.y);
  expect(title.x + title.width <= link.x || title.y + title.height <= link.y).toBe(true);
  await detail.click({ trial: true });
});

test('rotating a phone shortens the portrait cover and preserves the reading width', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  const name = '云海访客';
  const dialog = await openWorkshop(page, name);
  const portrait = await geometry(dialog, name);

  await page.setViewportSize({ width: 667, height: 375 });
  const landscape = await geometry(dialog, name);
  expect(landscape.frame.width).toBeGreaterThanOrEqual(portrait.frame.width);
  expect(landscape.media.height).toBeLessThan(portrait.media.height);

  await dialog.getByRole('button', { name: translate(registryMessages, 'en', 'expand_entry_content') }).click();
  await expect(dialog.getByRole('heading', { name: '正文起点' })).toBeInViewport({ ratio: 1 });
});

test('mobile summary grows with long title and metadata without reserving empty rows', async ({ page }) => {
  const viewport = { width: 390, height: 844 };
  await page.setViewportSize(viewport);
  const shortName = '霖仙怡';
  const sparse = await geometry(await openWorkshop(page, shortName), shortName);
  const longName = '行经北境雪山与南方海岸的云海访客';
  const titleOnlyDialog = await openWorkshop(page, longName);
  const titleOnly = await geometry(titleOnlyDialog, longName);
  expect(titleOnly.frame.height, 'wrapping title occupies real summary space').toBeGreaterThan(sparse.frame.height);
  const populatedDialog = await openWorkshop(page, longName, 'character', { metadata: true });
  const populated = await geometry(populatedDialog, longName);
  expect(populated.frame.height, 'metadata grows the card instead of filling reserved empty space').toBeGreaterThan(titleOnly.frame.height);
  await expect(populatedDialog.getByText('行过北境雪山与南方海岸，仍在寻找归途', { exact: true })).toBeVisible();
  for (const { frame } of [sparse, titleOnly, populated]) inside(frame, viewport);
  inside((await populatedDialog.getByText('行过北境雪山与南方海岸，仍在寻找归途', { exact: true }).boundingBox())!, viewport);
});

for (const initialHeight of [600, 844]) {
  test(`long mobile summary remains readable and operable at 600px: ${initialHeight === 600 ? 'direct open' : 'resize from 844px'}`, async ({ page }, testInfo) => {
    const viewport = { width: 390, height: 600 };
    const name = '行经北境雪山与南方海岸的云海访客';
    await page.setViewportSize({ width: viewport.width, height: initialHeight });
    const dialog = await openWorkshop(page, name, 'character', { metadata: true });
    await geometry(dialog, name);
    if (initialHeight !== viewport.height) await page.setViewportSize(viewport);
    const actual = await geometry(dialog, name);
    await testInfo.attach('long-summary-geometry', {
      body: JSON.stringify(actual, null, 2), contentType: 'application/json',
    });

    const title = dialog.getByRole('heading', { name, exact: true });
    const image = dialog.getByRole('img', { name, exact: true });
    const preview = dialog.getByRole('button', { name: translate(modalMessages, 'en', 'previewLarge', { name }) });
    const reveal = dialog.getByRole('button', { name: registryMessages.en.expand_entry_content });
    const close = dialog.getByRole('button', { name: modalMessages.en.closeDetails });
    // Intersection checks include clipping by the modal and its scroll region,
    // so a nominally in-viewport element in a zero-width card cannot pass.
    // Allow subpixel clipping at the media border; all controls are also exercised.
    for (const content of [title, image, preview, reveal, close]) {
      await expect(content).toBeVisible();
      await expect(content).toBeInViewport({ ratio: 0.99 });
    }
    inside(actual.frame, viewport);

    await preview.click();
    const previewDialog = page.getByRole('dialog', { name: translate(modalMessages, 'en', 'imagePreview', { name }) });
    await expect(previewDialog.getByRole('img', { name, exact: true })).toBeVisible();
    await previewDialog.getByRole('button', { name: modalMessages.en.closePreview }).click();
    await expect(previewDialog).toBeHidden();

    await reveal.click();
    const body = dialog.getByRole('heading', { name: '正文起点' });
    await expect(body).toBeVisible();
    await expect(body).toBeInViewport({ ratio: 1 });
    await expect(close).toBeInViewport({ ratio: 1 });
    await close.click();
    await expect(dialog).toBeHidden();
  });
}

for (const input of ['wheel', 'touch'] as const) {
  test(`oversized summary can be read to the end before a new ${input} gesture reveals the body`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 600 });
    const name = '行经北境雪山与南方海岸的云海访客'.repeat(5);
    const dialog = await openWorkshop(page, name, 'character', { metadata: true });
    const { frame } = await geometry(dialog, name);
    const end = dialog.getByText('行过北境雪山与南方海岸，仍在寻找归途', { exact: true });
    const reveal = dialog.getByRole('button', { name: registryMessages.en.expand_entry_content });
    const body = dialog.getByRole('heading', { name: '正文起点' });
    const x = frame.x + frame.width / 2;
    const y = frame.y + frame.height * 0.8;
    const session = input === 'touch' ? await page.context().newCDPSession(page) : null;
    try {
      if (session) {
        await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
        await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y - 150 }] });
        await nextFrames(page);
        await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y - 200 }] });
        await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      } else {
        await page.mouse.move(x, y);
        // One wheel burst must stop at the summary end, including its trailing events.
        for (const delta of [10, 10, 400, 40]) {
          await page.mouse.wheel(0, delta);
          await nextFrames(page);
        }
      }
      await expect(reveal).toBeVisible();
      await expect(end).toBeInViewport({ ratio: 0.99 });
      await expect(body).toHaveCount(0);
      // Trailing wheel or touch momentum must not carry past the summary end.
      await waitForSettledPage(page);
      await expect(end).toBeInViewport({ ratio: 0.99 });
      // A wheel gesture ends after a quiet period with no event to observe
      // (WHEEL_GESTURE_IDLE_MS, 120 ms, in @daoyuan/modal's vertical cover).
      // The gap is the input contract, so it is the one timed wait here.
      if (!session) await page.waitForTimeout(WHEEL_GESTURE_GAP_MS);

      if (session) {
        await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
        await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y - 80 }] });
        await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      } else {
        await page.mouse.wheel(0, 80);
      }
      await expect(reveal).toBeHidden();
      await expect(body).toBeInViewport({ ratio: 1 });
    } finally {
      await session?.detach();
    }
  });
}

test('a very tall portrait uses the remaining viewport budget and retains side space', async ({ page }) => {
  const viewport = { width: 390, height: 600 };
  await page.setViewportSize(viewport);
  const name = '长图词条';
  const dialog = await openWorkshop(page, name, 'character', { elongated: true });
  await dialog.getByRole('button', { name: numbered('portrait', 2) }).click();
  const actual = await geometry(dialog, name);
  expect(actual.pixels.width, 'height-capped image remains uncropped with side space').toBeLessThan(actual.media.width - 2);
  expect(actual.pixels.height).toBeLessThanOrEqual(actual.media.height + 1);
  inside(actual.frame, viewport);
  inside((await dialog.getByRole('heading', { name, exact: true }).boundingBox())!, viewport);
});

test('mobile portrait switching preserves the reading intent and can expand again', async ({ page }) => {
  const viewport = { width: 390, height: 844 };
  await page.setViewportSize(viewport);
  const name = '霖仙怡';
  const dialog = await openWorkshop(page, name);
  const first = await geometry(dialog, name);
  const secondButton = dialog.getByRole('button', { name: numbered('portrait', 2) });
  await secondButton.click();
  await expect(secondButton).toHaveAttribute('aria-pressed', 'true');
  const second = await geometry(dialog, name);
  expect(Math.abs(second.media.height - first.media.height)).toBeGreaterThan(2);
  const body = dialog.getByRole('heading', { name: '正文起点' });
  await expect(body).toBeHidden();
  await dialog.getByRole('button', { name: registryMessages.en.expand_entry_content }).click();
  await expect(body).toBeVisible();
  const compact = await geometry(dialog, name);
  expect(compact.media.height).toBeLessThan(second.media.height);
  await dialog.getByRole('button', { name: numbered('portrait', 1) }).click();
  await expect(body).toBeVisible();
  const switchedCompact = await geometry(dialog, name);
  expect(switchedCompact.media.height).toBeCloseTo(compact.media.height, 0);
  inside((await body.boundingBox())!, viewport);

  // One pull from the natural reading start restores the cover, without first
  // scrolling through the hidden summary or requiring another gesture.
  const bodyBox = (await body.boundingBox())!;
  const x = bodyBox.x + bodyBox.width / 2;
  const y = bodyBox.y + bodyBox.height / 2;
  const session = await page.context().newCDPSession(page);
  try {
    await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y + 80 }] });
    await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await expect(dialog.getByRole('button', { name: registryMessages.en.expand_entry_content })).toBeVisible();
  } finally {
    await session.detach();
  }
  const expanded = await geometry(dialog, name);
  expect(expanded.media.height).toBeCloseTo(first.media.height, 0);
  await expect(body).toBeHidden();
  inside(expanded.frame, viewport);
});

test('mobile cover motion stays composited and responds to interrupted touch gestures', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const session = await page.context().newCDPSession(page);
  const unsupportedProperties: string[] = [];
  session.on('Tracing.dataCollected', ({ value }) => {
    const events = value as unknown as Array<{
      name: string; args?: { data?: { unsupportedProperties?: string[] } };
    }>;
    for (const event of events) {
      if (event.name === 'Animation') {
        unsupportedProperties.push(...event.args?.data?.unsupportedProperties ?? []);
      }
    }
  });
  try {
    // A Lore entry has no cover gesture: its read toggle collapses the artwork (see the Lore layout test).
    const name = 'Cover motion';
    const dialog = await openWorkshop(page, name, 'character', { many: true });
    await geometry(dialog, name);
    await session.send('Tracing.start', {
      categories: 'devtools.timeline,blink.animations', transferMode: 'ReportEvents',
    });
    const portrait = dialog.getByRole('button', { name: numbered('portrait', 4), exact: true });
    await portrait.tap();
    await expect(portrait).toHaveAttribute('aria-pressed', 'true');
    await settleAnimations(page);
    await dialog.getByRole('button', { name: registryMessages.en.expand_entry_content }).tap();
    await expect.poll(() => page.evaluate(() => document.getAnimations().some((animation) => (
      animation.playState === 'running' && animation.effect?.getTiming().iterations !== Infinity
    ))), { message: 'the cover change plays an animation' }).toBe(true);
    const textScale = await dialog.getByRole('heading', { name, exact: true }).evaluate((element: HTMLElement) => (
      element.getBoundingClientRect().height / element.offsetHeight
    ));
    expect(Math.abs(textScale - 1), 'frame resizing does not squash the text').toBeLessThan(0.02);
    const imageDistortion = await dialog.getByRole('img', { name, exact: true }).evaluate((element: HTMLElement) => {
      const box = element.getBoundingClientRect();
      return Math.abs((box.width / element.offsetWidth) / (box.height / element.offsetHeight) - 1);
    });
    expect(imageDistortion, 'the portrait retains its proportions during frame resizing').toBeLessThan(0.02);
    const body = dialog.getByRole('heading', { name: '正文起点' });
    await expect(body).toBeVisible();
    await body.evaluate((heading) => {
      let node = heading.parentElement;
      while (node && (!/auto|scroll/.test(getComputedStyle(node).overflowY)
        || node.scrollHeight <= node.clientHeight)) node = node.parentElement;
      if (!node) throw new Error('Missing readable scroll container');
      node.scrollTop = 0;
    });
    // The title is on the card from the first frame; the body can still be below the card's moving edge.
    const titleBox = (await dialog.getByRole('heading', { name, exact: true }).boundingBox())!;
    await session.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [{ x: titleBox.x + titleBox.width / 2, y: titleBox.y + titleBox.height / 2 }],
    });
    await session.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{ x: titleBox.x + titleBox.width / 2, y: titleBox.y + titleBox.height / 2 + 80 }],
    });
    await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await expect(body, 'a fresh pull at the top can reverse the running animation').toBeHidden();
    const endJump = await dialog.evaluate(async (element) => {
      await Promise.all(element.getAnimations({ subtree: true })
        .filter((animation) => animation.effect?.getTiming().iterations !== Infinity)
        .map((animation) => animation.finished.catch(() => undefined)));
      const before = element.getBoundingClientRect();
      await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      const after = element.getBoundingClientRect();
      return Math.max(Math.abs(after.y - before.y), Math.abs(after.height - before.height));
    });
    await expect(dialog.getByRole('button', { name: registryMessages.en.expand_entry_content })).toBeVisible();
    expect(endJump, 'finishing the animation does not move or resize the card').toBeLessThan(1);
    const complete = new Promise<void>((resolve) => session.once('Tracing.tracingComplete', () => resolve()));
    await session.send('Tracing.end');
    await complete;
    expect(unsupportedProperties, 'no animated property requires main-thread rendering').toEqual([]);
  } finally {
    await session.detach();
  }
});

test('a new image settles cover motion built for the previous proportions', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const dialog = await openWorkshop(page, 'Interrupted proportions', 'character', { many: true });
  await geometry(dialog, 'Interrupted proportions');
  await dialog.getByRole('button', { name: registryMessages.en.expand_entry_content }).tap();
  await geometry(dialog, 'Interrupted proportions');
  await dialog.evaluate((element) => {
    const content = element.querySelector<HTMLElement>('.c-modal-entry__content')!;
    content.scrollTop = 0;
    content.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: -80 }));
  });
  await expect(dialog.getByRole('button', { name: registryMessages.en.expand_entry_content })).toBeVisible();
  const paused = await dialog.evaluate((element) => {
    const animations = element.getAnimations({ subtree: true }).filter((animation) => (
      !(animation instanceof CSSAnimation) && !(animation instanceof CSSTransition)
    ));
    // Hold the real compositor timeline halfway through expansion, making the
    // otherwise short race deterministic without mocking the layout engine.
    for (const animation of animations) {
      animation.pause();
      animation.currentTime = Number(animation.effect!.getComputedTiming().duration) / 2;
    }
    return animations.length;
  });
  expect(paused, 'the real cover resize is in flight').toBeGreaterThan(0);
  await dialog.getByRole('button', { name: numbered('portrait', 4), exact: true }).evaluate((button: HTMLButtonElement) => button.click());
  await expect(dialog.getByRole('button', { name: numbered('portrait', 4), exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(() => dialog.evaluate((element: HTMLElement) => {
    const box = element.getBoundingClientRect();
    return Math.max(Math.abs(box.width - element.offsetWidth), Math.abs(box.height - element.offsetHeight));
  }), { message: 'the new image uses its current layout without stale frame scaling' }).toBeLessThan(1);
  inside((await geometry(dialog, 'Interrupted proportions')).frame, { width: 390, height: 844 });
});

for (const width of [1280, 390]) {
  test.describe(`portrait previews at ${width}px`, () => {
    test.use({
      viewport: { width, height: 844 },
      isMobile: width === 390,
      hasTouch: width === 390,
      deviceScaleFactor: 1,
    });

    test('portrait preview cards move continuously without compositor failures', async ({ page }) => {
      const session = await page.context().newCDPSession(page);
      const compositorFailures: Array<{
        compositeFailed?: number; unsupportedProperties?: string[];
      }> = [];
      session.on('Tracing.dataCollected', ({ value }) => {
        const events = value as unknown as Array<{
          name: string; args?: { data?: { compositeFailed?: number; unsupportedProperties?: string[] } };
        }>;
        for (const event of events) {
          const data = event.args?.data;
          if (event.name === 'Animation' && (data?.compositeFailed || data?.unsupportedProperties?.length)) {
            compositorFailures.push(data);
          }
        }
      });
      try {
        const dialog = await openWorkshop(page, 'Preview motion', 'character', { many: true });
        await geometry(dialog, 'Preview motion');
        await session.send('Tracing.start', {
          categories: 'devtools.timeline,blink.animations', transferMode: 'ReportEvents',
        });
        if (width === 1280) {
          await dialog.getByRole('button', { name: numbered('portrait', 1), exact: true }).hover();
          await expectPortraitPreviewPaint(dialog, true);
          await settleAnimations(page);
          await dialog.getByRole('button', { name: numbered('portrait', 4), exact: true }).hover();
          const widths = await dialog.getByTestId('modal-portrait-preview').evaluate((preview) => (
            new Promise<number[]>((resolve) => {
              const values: number[] = [];
              const started = performance.now();
              const sample = () => {
                const image = preview.querySelectorAll('img')[3]!;
                values.push(image.getBoundingClientRect().width);
                if (performance.now() - started < 300) requestAnimationFrame(sample);
                else resolve(values);
              };
              requestAnimationFrame(sample);
            })
          ));
          expect(new Set(widths.map(Math.round)).size,
            'the active card grows through intermediate sizes instead of swapping rail snapshots').toBeGreaterThan(2);
          await page.mouse.move(5, 5);
        } else {
          const start = dialog.getByRole('button', { name: numbered('portrait', 2), exact: true });
          await start.tap();
          await expectPortraitPreviewPaint(dialog, true);
          await settleAnimations(page);
          const from = (await start.boundingBox())!;
          const to = (await dialog.getByRole('button', { name: numbered('portrait', 5), exact: true }).boundingBox())!;
          const x = from.x + from.width / 2;
          const y = from.y + from.height / 2;
          await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
          for (const progress of [1 / 3, 2 / 3, 1]) {
            await session.send('Input.dispatchTouchEvent', {
              type: 'touchMove', touchPoints: [{ x, y: y + (to.y + to.height / 2 - y) * progress }],
            });
            await nextFrames(page);
          }
          await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
          await expect(dialog.getByRole('button', { name: numbered('portrait', 5), exact: true })).toHaveAttribute('aria-pressed', 'true');
        }
        await settleAnimations(page);
        const complete = new Promise<void>((resolve) => session.once('Tracing.tracingComplete', () => resolve()));
        await session.send('Tracing.end');
        await complete;
        expect(compositorFailures, 'preview highlighting and movement stay on the compositor').toEqual([]);
      } finally {
        await session.detach();
      }
    });

    for (const stylesheet of ['wiki', 'workshop'] as const) {
      test(`portrait previews keep background and close chrome painted with ${stylesheet} styles`, async ({ page }, testInfo) => {
        const dialog = await openWorkshop(page, 'Paint stability', 'character', { many: true, shell: true, stylesheet });
        // Select a landscape image after a portrait, exercising the ratio change
        // before observing stationary chrome through preview enter/update/exit.
        const target = dialog.getByRole('button', { name: numbered('portrait', 4), exact: true });
        await target.evaluate((button: HTMLButtonElement) => button.click());
        if (width === 390) await expectPortraitPreviewPaint(dialog, true);
        await geometry(dialog, 'Paint stability');
        await expectPortraitPreviewPaint(dialog, false);
        const regions = [(await dialog.getByRole('button', { name: modalMessages.en.closeDetails, exact: true }).boundingBox())!];
        if (width === 390) {
          regions.push((await page.getByRole('banner').filter({ hasText: 'Modal layout fixture' }).boundingBox())!);
          regions.push((await page.getByRole('navigation', { name: 'Mobile navigation', exact: true }).boundingBox())!);
        } else {
          regions.push({ x: 10, y: 10, width: 100, height: 60 });
        }
        const frames: Buffer[] = [];
        const session = await page.context().newCDPSession(page);
        const firstFrame = new Promise<void>((resolve) => {
          session.on('Page.screencastFrame', (event: { data: string; sessionId: number }) => {
            frames.push(Buffer.from(event.data, 'base64'));
            // A frame can still arrive while the session detaches; it needs no acknowledgement.
            void session.send('Page.screencastFrameAck', { sessionId: event.sessionId }).catch(() => undefined);
            resolve();
          });
        });
        try {
          await session.send('Page.startScreencast', { format: 'png', everyNthFrame: 1 });
          await firstFrame;
          await target.hover();
          await expectPortraitPreviewPaint(dialog, true);
          await dialog.getByRole('button', { name: numbered('portrait', 2), exact: true }).hover();
          await waitForSettledPage(page);
          await page.mouse.move(1, 1);
          await expectPortraitPreviewPaint(dialog, false);
          await waitForSettledPage(page);
          await session.send('Page.stopScreencast');
        } finally {
          await session.detach();
        }
        expect(frames.length, 'sample actual presented frames through the transitions').toBeGreaterThan(3);
        const { width: frameWidth } = await sharp(frames[0]!).metadata();
        const scale = frameWidth! / width;
        const crops = regions.map((box) => ({
          left: Math.ceil(box.x * scale) + 2, top: Math.ceil(box.y * scale) + 2,
          width: Math.floor(box.width * scale) - 4, height: Math.floor(box.height * scale) - 4,
        }));
        const reference = await Promise.all(crops.map((crop) => sharp(frames[0]!).extract(crop).removeAlpha().raw().toBuffer()));
        let worstRatio = 0;
        let worstFrame = frames[0]!;
        for (const frame of frames.slice(1)) {
          for (const [index, crop] of crops.entries()) {
            const pixels = await sharp(frame).extract(crop).removeAlpha().raw().toBuffer();
            let changed = 0;
            for (let offset = 0; offset < pixels.length; offset += 3) {
              if ([0, 1, 2].some((channel) => Math.abs(pixels[offset + channel]! - reference[index]![offset + channel]!) > 24)) changed += 1;
            }
            const ratio = changed / (pixels.length / 3);
            if (ratio > worstRatio) { worstRatio = ratio; worstFrame = frame; }
          }
        }
        await testInfo.attach(`${stylesheet}-${width}-chrome-worst-frame`, { body: worstFrame, contentType: 'image/png' });
        // Permit a few antialiased edge pixels to rasterize differently when
        // layers change; a missing or fading control changes its whole glyph.
        expect(worstRatio, 'stationary shell and close controls never disappear or crossfade').toBeLessThan(0.01);
        await dialog.getByRole('button', { name: modalMessages.en.closeDetails, exact: true }).click();
        await expect(dialog).toBeHidden();
      });
    }
  });
}

test('missing portrait keeps a visible fallback and readable body', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 720 });
  const dialog = await openWorkshop(page, '缺图词条', 'missing');
  const fallback = dialog.getByRole('img', { name: translate(registryMessages, 'en', 'value_image_unavailable', { value1: '缺图词条' }) });
  await expect(fallback).toBeVisible();
  inside((await fallback.boundingBox())!, { width: 390, height: 720 });
  await dialog.getByRole('button', { name: registryMessages.en.expand_entry_content }).click();
  await expect(dialog.getByRole('heading', { name: '正文起点' })).toBeVisible();
});

for (const tall of [false, true]) {
  test(`server rendered portrait reserves known geometry before pixels load: ${tall ? 'tall' : 'ordinary'}`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    let release!: () => void;
    const ready = new Promise<void>((resolve) => { release = resolve; });
    await page.route('https://modal-layout.example/**', async (route) => {
      await ready;
      const body = await sharp({ create: {
        width: tall ? 941 : 1000, height: tall ? 1672 : 1500, channels: 3, background: '#a9bdad',
      } }).webp().toBuffer();
      await route.fulfill({ contentType: 'image/webp', body });
    });
    try {
      await page.goto(`${fixture.origin}/ssr${tall ? '?tall' : ''}`, { waitUntil: 'domcontentloaded' });
      const dialog = page.getByRole('dialog', { name: 'Server portrait' });
      const image = dialog.getByRole('img', { name: 'Server portrait' });
      const trigger = dialog.getByRole('button', { name: translate(modalMessages, 'en', 'previewLarge', { name: 'Server portrait' }) });
      await expect(dialog).toBeVisible();
      expect(await image.evaluate((node: HTMLImageElement) => node.naturalWidth)).toBe(0);
      const pendingFrame = (await dialog.boundingBox())!;
      const pendingMedia = (await trigger.boundingBox())!;
      expect(pendingMedia.height).toBeGreaterThan(pendingMedia.width);
      release();
      const loaded = await geometry(dialog, 'Server portrait');
      expect(loaded.frame).toEqual(pendingFrame);
      expect(loaded.media).toEqual(pendingMedia);
    } finally {
      release();
      await page.unrouteAll({ behavior: 'wait' });
    }
  });
}
