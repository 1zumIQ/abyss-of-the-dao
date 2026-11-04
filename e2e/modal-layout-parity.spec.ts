import { expect, test, type Locator, type Page } from '@playwright/test';
import sharp from 'sharp';
import { startModalLayoutServer } from './fixtures/modal-layout-server';

type Box = NonNullable<Awaited<ReturnType<Locator['boundingBox']>>>;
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

async function openWiki(page: Page, name: string) {
  await page.goto('/v53');
  const button = page.getByRole('button', { name: "Search characters" });
  const search = page.getByRole('searchbox', { name: "Search characters" });
  await button.or(search).first().waitFor({ state: 'visible' });
  if (await button.isVisible()) await button.click();
  await search.fill(name);
  await page.waitForURL(`**/v53?q=${encodeURIComponent(name)}`);
  await page.getByRole('link', { name: `View ${name} details`, exact: true }).click();
  const dialog = page.getByRole('dialog', { name, exact: true });
  await expect(dialog).toBeVisible();
  return dialog;
}

async function openWorkshop(page: Page, name: string, kind = 'character', options: { metadata?: boolean; elongated?: boolean; many?: boolean } = {}) {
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
  await page.goto(`${fixture.origin}/?${query}`);
  const dialog = page.getByRole('dialog', { name, exact: true });
  await expect(dialog).toBeVisible();
  return dialog;
}

async function geometry(dialog: Locator, name: string) {
  const image = dialog.getByRole('img', { name, exact: true });
  await expect.poll(() => image.evaluate((node: HTMLImageElement) => node.complete && node.naturalWidth > 0)).toBe(true);
  // Observe settled rendered geometry; this is not a copy of the CSS sizing rule.
  await image.evaluate(async (node) => {
    await Promise.all(node.ownerDocument.getAnimations().filter((animation) => animation.effect?.getTiming().iterations !== Infinity)
      .map((animation) => animation.finished.catch(() => undefined)));
  });
  // A progressive renderer can replace its decoded thumbnail with the original
  // at animation completion. Wait for the currently accessible layer as well.
  await expect.poll(() => image.evaluate((node: HTMLImageElement) => node.complete && node.naturalWidth > 0)).toBe(true);
  return {
    frame: (await dialog.boundingBox())!,
    media: (await dialog.getByRole('button', { name: `Preview ${name} at full size` }).boundingBox())!,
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
  await dialog.getByRole('button', { name: `Preview ${name} at full size` }).click();
  const image = page.getByRole('dialog', { name: `${name} image preview` }).getByRole('img', { name, exact: true });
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
  const action = (await dialog.getByRole('button', { name: "Expand entry content" }).boundingBox())!;
  const trailingSpace = frame.y + frame.height - Math.max(title.y + title.height, action.y + action.height);
  const visibleRowHeight = Math.max(title.height, action.height);
  await testInfo.attach('summary-spacing', {
    body: JSON.stringify({ frame, title, action, trailingSpace, visibleRowHeight }, null, 2), contentType: 'application/json',
  });
  await page.screenshot({ path: '/tmp/modal-layout-sparse-summary.png' });
  expect(trailingSpace, 'space below the summary is no taller than its visible content row').toBeLessThanOrEqual(visibleRowHeight);
  inside(frame, viewport);
});

for (const viewport of [{ width: 390, height: 844 }, { width: 390, height: 720 }, { width: 1280, height: 900 }]) {
  for (const portrait of [{ name: '霖仙怡', tall: false }, { name: '李铭', tall: true }]) {
    test(`character layout matches Wiki: ${portrait.name} at ${viewport.width}x${viewport.height}`, async ({ page, context }, testInfo) => {
      test.setTimeout(90_000);
      await page.setViewportSize(viewport);
      const wiki = await openWiki(page, portrait.name);
      if (portrait.tall) await wiki.getByRole('button', { name: "portrait 3" }).click();
      const baseline = await geometry(wiki, portrait.name);
      const workshopPage = await context.newPage();
      await workshopPage.setViewportSize(viewport);
      const workshop = await openWorkshop(workshopPage, portrait.name);
      if (portrait.tall) await workshop.getByRole('button', { name: "portrait 2" }).click();
      const actual = await geometry(workshop, portrait.name);
      await testInfo.attach('rendered-geometry', { body: JSON.stringify({ viewport, baseline, actual }, null, 2), contentType: 'application/json' });
      await page.screenshot({ path: `/tmp/modal-layout-wiki-${portrait.name}-${viewport.width}x${viewport.height}.png` });
      await workshopPage.screenshot({ path: `/tmp/modal-layout-workshop-${portrait.name}-${viewport.width}x${viewport.height}.png` });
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
        await workshop.getByRole('button', { name: "image 2" }).click();
        await expect(workshop.getByRole('button', { name: "image 2" })).toHaveAttribute('aria-pressed', 'true');
        await expect(workshop.getByRole('switch')).toHaveCount(0);
        await workshop.getByRole('button', { name: "Expand entry content" }).click();
      } else {
        const baseline = (await wiki.boundingBox())!;
        const actual = (await workshop.boundingBox())!;
        expect(actual.width).toBeCloseTo(baseline.width, 0);
        expect(actual.height).toBeCloseTo(baseline.height, 0);
        await expect(workshop.getByRole('button', { name: "Expand entry content" })).toHaveCount(0);
      }
      await expect(workshop.getByRole('heading', { name: '正文起点' })).toBeVisible();
      inside((await wiki.boundingBox())!, viewport);
      inside((await workshop.boundingBox())!, viewport);
      const lastParagraph = workshop.getByText('第 35 段：沿山路前行，记录山川和人物的故事。', { exact: true });
      await lastParagraph.scrollIntoViewIfNeeded();
      inside((await lastParagraph.boundingBox())!, viewport);
      await workshopPage.keyboard.press('Escape');
      await expect(workshop).toBeHidden();
      await expect(workshopPage.getByRole('status')).toContainText('closed');
    });
  }
}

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
    await page.screenshot({ path: `/tmp/modal-layout-long-summary-${initialHeight}-to-600.png` });

    const title = dialog.getByRole('heading', { name, exact: true });
    const image = dialog.getByRole('img', { name, exact: true });
    const preview = dialog.getByRole('button', { name: `Preview ${name} at full size` });
    const reveal = dialog.getByRole('button', { name: "Expand entry content" });
    const close = dialog.getByRole('button', { name: "Close details" });
    // Intersection checks include clipping by the modal and its scroll region,
    // so a nominally in-viewport element in a zero-width card cannot pass.
    // Allow subpixel clipping at the media border; all controls are also exercised.
    for (const content of [title, image, preview, reveal, close]) {
      await expect(content).toBeVisible();
      await expect(content).toBeInViewport({ ratio: 0.99 });
    }
    inside(actual.frame, viewport);

    await preview.click();
    const previewDialog = page.getByRole('dialog', { name: `${name} image preview` });
    await expect(previewDialog.getByRole('img', { name, exact: true })).toBeVisible();
    await previewDialog.getByRole('button', { name: "Close preview" }).click();
    await expect(previewDialog).toBeHidden();
    await expect(preview).toBeFocused();

    await reveal.click();
    const body = dialog.getByRole('heading', { name: '正文起点' });
    await expect(body).toBeVisible();
    await expect(body).toBeInViewport({ ratio: 1 });
    await expect(close).toBeInViewport({ ratio: 1 });
    await close.click();
    await expect(dialog).toBeHidden();
    await expect(page.getByRole('status')).toContainText('closed');
  });
}

for (const input of ['wheel', 'touch'] as const) {
  test(`oversized summary can be read to the end before a new ${input} gesture reveals the body`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 600 });
    const name = '行经北境雪山与南方海岸的云海访客'.repeat(5);
    const dialog = await openWorkshop(page, name, 'character', { metadata: true });
    const { frame } = await geometry(dialog, name);
    const end = dialog.getByText('行过北境雪山与南方海岸，仍在寻找归途', { exact: true });
    const reveal = dialog.getByRole('button', { name: "Expand entry content" });
    const body = dialog.getByRole('heading', { name: '正文起点' });
    const x = frame.x + frame.width / 2;
    const y = frame.y + frame.height * 0.8;
    const session = input === 'touch' ? await page.context().newCDPSession(page) : null;
    try {
      if (session) {
        await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
        await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y - 150 }] });
        await page.waitForTimeout(30);
        await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y - 200 }] });
        await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      } else {
        await page.mouse.move(x, y);
        // One wheel burst must stop at the summary end, including its trailing events.
        for (const delta of [10, 10, 400, 40]) {
          await page.mouse.wheel(0, delta);
          await page.waitForTimeout(30);
        }
      }
      await expect(reveal).toBeVisible();
      await expect(end).toBeInViewport({ ratio: 0.99 });
      await expect(body).toHaveCount(0);
      await page.waitForTimeout(200);
      await expect(end).toBeInViewport({ ratio: 0.99 });

      if (session) {
        await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
        await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y - 80 }] });
        await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      } else {
        await page.mouse.wheel(0, 80);
      }
      await expect(reveal).toBeHidden();
      await expect(body).toBeInViewport({ ratio: 1 });
      await dialog.getByRole('button', { name: "Close details" }).click();
      await expect(dialog).toBeHidden();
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
  await dialog.getByRole('button', { name: "portrait 2" }).click();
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
  const secondButton = dialog.getByRole('button', { name: "portrait 2" });
  await secondButton.click();
  await expect(secondButton).toHaveAttribute('aria-pressed', 'true');
  const second = await geometry(dialog, name);
  expect(Math.abs(second.media.height - first.media.height)).toBeGreaterThan(2);
  const body = dialog.getByRole('heading', { name: '正文起点' });
  await expect(body).toBeHidden();
  await dialog.getByRole('button', { name: "Expand entry content" }).click();
  await expect(body).toBeVisible();
  const compact = await geometry(dialog, name);
  expect(compact.media.height).toBeLessThan(second.media.height);
  await dialog.getByRole('button', { name: "portrait 1" }).click();
  await expect(body).toBeVisible();
  const switchedCompact = await geometry(dialog, name);
  expect(switchedCompact.media.height).toBeCloseTo(compact.media.height, 0);
  inside((await body.boundingBox())!, viewport);

  // A fresh downward reading gesture at the top expands the cover again.
  // Locate the scrollable ancestor from visible body semantics, not app classes.
  const compactBox = (await dialog.boundingBox())!;
  await page.mouse.move(compactBox.x + compactBox.width / 2, compactBox.y + 20);
  await expect.poll(async () => {
    if (await dialog.getByRole('button', { name: "Expand entry content" }).isVisible()) return true;
    // During expansion the body is already inert while its reveal control is
    // still waiting for the transition to settle. Let that transition finish.
    if (!(await body.isVisible())) return false;
    await body.evaluate((heading) => {
      let node = heading.parentElement;
      while (node && (!/auto|scroll/.test(getComputedStyle(node).overflowY)
        || node.scrollHeight <= node.clientHeight)) node = node.parentElement;
      if (!node) throw new Error('Missing readable scroll container');
      node.scrollTop = 0;
    });
    await page.mouse.wheel(0, -100);
    return dialog.getByRole('button', { name: "Expand entry content" }).isVisible();
  }).toBe(true);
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
  const settle = () => page.evaluate(async () => {
    await Promise.all(document.getAnimations()
      .filter((animation) => animation.effect?.getTiming().iterations !== Infinity)
      .map((animation) => animation.finished.catch(() => undefined)));
  });
  try {
    for (const kind of ['character', 'lore']) {
      const name = 'Cover motion';
      const dialog = await openWorkshop(page, name, kind, { many: true });
      await geometry(dialog, name);
      await session.send('Tracing.start', {
        categories: 'devtools.timeline,blink.animations', transferMode: 'ReportEvents',
      });
      if (kind === 'character') {
        const portrait = dialog.getByRole('button', { name: 'portrait 4', exact: true });
        await portrait.tap();
        await expect(portrait).toHaveAttribute('aria-pressed', 'true');
        await settle();
      }
      await dialog.getByRole('button', { name: 'Expand entry content' }).tap();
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
      const bodyBox = (await body.boundingBox())!;
      await session.send('Input.dispatchTouchEvent', {
        type: 'touchStart',
        touchPoints: [{ x: bodyBox.x + bodyBox.width / 2, y: bodyBox.y + bodyBox.height / 2 }],
      });
      await session.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: [{ x: bodyBox.x + bodyBox.width / 2, y: bodyBox.y + bodyBox.height / 2 + 80 }],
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
      await expect(dialog.getByRole('button', { name: 'Expand entry content' })).toBeVisible();
      expect(endJump, 'finishing the animation does not move or resize the card').toBeLessThan(1);
      const complete = new Promise<void>((resolve) => session.once('Tracing.tracingComplete', () => resolve()));
      await session.send('Tracing.end');
      await complete;
    }
    expect(unsupportedProperties, 'no animated property requires main-thread rendering').toEqual([]);
  } finally {
    await session.detach();
  }
});

test('portrait preview updates use native transitions without compositor failures', async ({ page }) => {
  let capturedTransitions = 0;
  await page.exposeFunction('recordPreviewTransition', () => { capturedTransitions += 1; });
  await page.addInitScript(() => {
    const original = document.startViewTransition.bind(document);
    document.startViewTransition = (...args) => {
      const transition = original(...args);
      const record = Reflect.get(window, 'recordPreviewTransition') as () => Promise<void>;
      void transition.ready.then(record, () => undefined);
      return transition;
    };
  });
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
  const settle = () => page.evaluate(async () => {
    await Promise.all(document.getAnimations()
      .filter((animation) => animation.effect?.getTiming().iterations !== Infinity)
      .map((animation) => animation.finished.catch(() => undefined)));
  });
  try {
    for (const width of [1280, 390]) {
      await page.setViewportSize({ width, height: 844 });
      const dialog = await openWorkshop(page, 'Preview motion', 'character', { many: true });
      await geometry(dialog, 'Preview motion');
      const before = capturedTransitions;
      await session.send('Tracing.start', {
        categories: 'devtools.timeline,blink.animations', transferMode: 'ReportEvents',
      });
      if (width === 1280) {
        await dialog.getByRole('button', { name: 'portrait 1', exact: true }).hover();
        await expect.poll(() => capturedTransitions).toBeGreaterThan(before);
        await settle();
        const afterEnter = capturedTransitions;
        await dialog.getByRole('button', { name: 'portrait 4', exact: true }).hover();
        await expect.poll(() => capturedTransitions).toBeGreaterThan(afterEnter);
        await settle();
        await page.mouse.move(5, 5);
      } else {
        const start = dialog.getByRole('button', { name: 'portrait 2', exact: true });
        await start.tap();
        await expect.poll(() => capturedTransitions).toBeGreaterThan(before);
        await settle();
        const afterTap = capturedTransitions;
        const from = (await start.boundingBox())!;
        const to = (await dialog.getByRole('button', { name: 'portrait 5', exact: true }).boundingBox())!;
        const x = from.x + from.width / 2;
        const y = from.y + from.height / 2;
        await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
        for (const progress of [1 / 3, 2 / 3, 1]) {
          await session.send('Input.dispatchTouchEvent', {
            type: 'touchMove', touchPoints: [{ x, y: y + (to.y + to.height / 2 - y) * progress }],
          });
          await page.waitForTimeout(35);
        }
        await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        await expect(dialog.getByRole('button', { name: 'portrait 5', exact: true })).toHaveAttribute('aria-pressed', 'true');
        await expect.poll(() => capturedTransitions).toBeGreaterThan(afterTap);
      }
      await settle();
      const complete = new Promise<void>((resolve) => session.once('Tracing.tracingComplete', () => resolve()));
      await session.send('Tracing.end');
      await complete;
    }
    expect(compositorFailures, 'preview highlighting and movement stay on the compositor').toEqual([]);
  } finally {
    await session.detach();
  }
});

test('missing portrait keeps a visible fallback and readable body', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 720 });
  const dialog = await openWorkshop(page, '缺图词条', 'missing');
  const fallback = dialog.getByRole('img', { name: "缺图词条 image unavailable" });
  await expect(fallback).toBeVisible();
  inside((await fallback.boundingBox())!, { width: 390, height: 720 });
  await dialog.getByRole('button', { name: "Expand entry content" }).click();
  await expect(dialog.getByRole('heading', { name: '正文起点' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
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
      const trigger = dialog.getByRole('button', { name: "Preview Server portrait at full size" });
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
