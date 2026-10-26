import { devices, expect, test, type Locator, type Page, type Route } from '@playwright/test';

import {
  compileWorkshopStyles,
  startStaticReactSpa,
  type StaticReactSpa,
} from './static-react-spa';

let fixture: StaticReactSpa;

test.beforeAll(async () => {
  const stylesheet = new URL('../../../src/app/globals.css', import.meta.url);
  fixture = await startStaticReactSpa({
    directory: new URL('../preview-panel/', import.meta.url),
    conditions: ['cloudflare', 'style'],
    compiledStyles: await compileWorkshopStyles(stylesheet),
  });
});

test.afterAll(async () => { await fixture?.close(); });

async function scrollToPageEnd(page: Page) {
  await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }));
}

async function scrollAbovePreview(page: Page, target: Locator) {
  const [content, header, preview] = await Promise.all([
    target.boundingBox(),
    page.getByRole('banner', { name: 'Workshop navigation' }).boundingBox(),
    page.getByRole('region', { name: 'Preview', exact: true }).boundingBox(),
  ]);
  if (!content || !header || !preview) throw new Error('Release reading surfaces are unavailable');
  expect(preview.y - header.y - header.height).toBeGreaterThanOrEqual(content.height);
  // Scroll the page as a reader would: browser scrollIntoView does not account for overlapping chrome.
  const readingCenter = (header.y + header.height + preview.y - content.height) / 2;
  await page.evaluate((delta) => window.scrollBy({ top: delta, behavior: 'instant' }), content.y - readingCenter);
  const visible = await target.boundingBox();
  if (!visible) throw new Error('Release content is unavailable after scrolling');
  expect(visible.y).toBeGreaterThanOrEqual(header.y + header.height);
  expect(visible.y + visible.height).toBeLessThanOrEqual(preview.y);
}

async function expandPreview(page: Page) {
  const expand = page.getByRole('button', { name: 'Expand preview', exact: true });
  if (await expand.isVisible()) await expand.click();
  await expect(page.getByRole('button', { name: 'Collapse preview', exact: true })).toBeVisible();
}

test.describe('mobile preview', () => {
  // `defaultBrowserType` is worker-scoped and cannot be overridden inside a describe group.
  test.use({
    viewport: devices['Pixel 7'].viewport,
    deviceScaleFactor: devices['Pixel 7'].deviceScaleFactor,
    isMobile: devices['Pixel 7'].isMobile,
    hasTouch: devices['Pixel 7'].hasTouch,
  });

  test('a hidden expanded mobile preview leaves outside taps and the tab bar intact', async ({ page }) => {
    await page.addInitScript(() => {
      const original = document.startViewTransition.bind(document);
      let transitions = 0;
      Object.defineProperty(window, 'previewTransitionCount', { get: () => transitions });
      document.startViewTransition = (...args) => {
        transitions += 1;
        return original(...args);
      };
    });
    await page.goto(`${fixture.origin}/?dismissal`);
    await expect(page.getByRole('button', { name: 'Collapse preview', exact: true })).toBeHidden();
    await page.getByRole('button', { name: 'Outside action', exact: true }).tap();
    await expect(page.getByRole('status').filter({ hasText: 'Outside actions: 1' })).toBeVisible();
    expect(await page.evaluate((): unknown => Reflect.get(window, 'previewTransitionCount'))).toBe(0);
    const tabs = page.getByRole('navigation', { name: 'Workshop tabs' });
    await expect(tabs).toBeVisible();
    await expect(tabs).toBeInViewport();
  });
});

for (const viewport of [
  { width: 1440, height: 900 },
  { width: 1280, height: 800 },
  { width: 1024, height: 800 },
  { width: 800, height: 800 },
  { width: 2724, height: 1712 },
]) {
  test(`release content remains reachable around the preview at ${viewport.width}×${viewport.height}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(`${fixture.origin}/?expanded=false`);
    await expect(page.getByRole('button', { name: /^Character 80\b/ })).toBeVisible();

    for (const expanded of [false, true]) {
      await test.step(expanded ? 'Expanded preview' : 'Collapsed preview', async () => {
        if (expanded) await expandPreview(page);
        const next = page.getByRole('button', { name: 'Next page', exact: true });
        await scrollToPageEnd(page);
        await next.click();
        await expect(page.getByRole('button', { name: /^Character 90\b/ })).toBeVisible();
        await expect(next).toBeDisabled();

        const previous = page.getByRole('button', { name: 'Previous page', exact: true });
        if (expanded) await expandPreview(page);
        await scrollToPageEnd(page);
        await page.getByRole('button', { name: /^Character 90\b/ }).focus();
        await page.keyboard.press('Tab');
        await expect(previous).toBeFocused();
        await expect(previous).toBeInViewport();
        await previous.click({ trial: true });
        await page.keyboard.press('Enter');
        await expect(page.getByRole('button', { name: /^Character 80\b/ })).toBeVisible();
        await expect(previous).toBeDisabled();

        if (expanded) await expandPreview(page);
        await scrollToPageEnd(page);
        const relations = page.getByRole('region', { name: 'Dependencies and conflicts', exact: true });
        for (const name of ['daoyuan.dependency_8', 'daoyuan.conflict_8']) {
          const relation = relations.getByText(name, { exact: true });
          await scrollAbovePreview(page, relation);
          await expect(relation).toBeInViewport({ ratio: 1 });
          await relation.click({ trial: true });
        }
      });
    }
  });
}

// The fixture button mirrors a padded image control. The real gallery thumb fills its button and its
// image is natively draggable, so this gesture is only reachable there through padded variants.
test('an outside image button collapses the preview after a child press and parent release', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 1024 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`${fixture.origin}/?dismissal&expanded=false`);
  const expand = page.getByRole('button', { name: 'Expand preview', exact: true });
  await expand.click();
  await expect(page.getByRole('button', { name: 'Collapse preview', exact: true })).toBeVisible();

  const action = page.getByRole('button', { name: 'Image action', exact: true });
  const actionBox = await action.boundingBox();
  const imageBox = await action.locator('img').boundingBox();
  if (!actionBox || !imageBox) throw new Error('Outside image control geometry is unavailable');
  expect(actionBox.width).toBeGreaterThan(imageBox.width);
  const pressX = imageBox.x + imageBox.width / 2;
  const pressY = imageBox.y + imageBox.height / 2;
  const releaseX = actionBox.x + actionBox.width - 8;
  // Guard the gesture itself: Chromium retargets the click to the common ancestor button only when
  // the press really lands on the child and the release really leaves it.
  expect(await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.tagName, { x: pressX, y: pressY }))
    .toBe('IMG');
  expect(await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.tagName, { x: releaseX, y: pressY }))
    .toBe('BUTTON');

  await page.mouse.move(pressX, pressY);
  await page.mouse.down();
  await page.mouse.move(releaseX, pressY, { steps: 4 });
  await page.mouse.up();
  await expect(page.getByRole('status').filter({ hasText: 'Outside actions: 1' })).toBeVisible();
  // The action ran first; the dock still collapses even though the pressed image is not in the
  // click's composed path.
  await expect(expand).toBeVisible();
});

for (const button of ['middle', 'right'] as const) {
  test(`an outside ${button} press collapses the preview immediately`, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(`${fixture.origin}/?dismissal&expanded=false`);
    await page.getByRole('button', { name: 'Expand preview', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Collapse preview', exact: true })).toBeVisible();

    const outside = page.getByRole('button', { name: 'Outside action', exact: true });
    const outsideBox = await outside.boundingBox();
    if (!outsideBox) throw new Error('Outside action is unavailable');
    // The expanded sticky dock can cover the control's center; press its exposed top-left corner.
    const point = { x: outsideBox.x + 4, y: outsideBox.y + 4 };
    expect(await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.textContent, point))
      .toBe('Outside action');
    // Middle/right presses emit auxclick/contextmenu, never click: Radix must dismiss on pointerdown.
    await page.mouse.click(point.x, point.y, { button });
    await expect(page.getByRole('button', { name: 'Expand preview', exact: true })).toBeVisible();
    await expect(page.getByRole('status').filter({ hasText: 'Outside actions: 0' })).toBeVisible();
  });
}

test('a short page keeps both preview states and its page action reachable', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`${fixture.origin}/?dismissal&expanded=false`);
  const outside = page.getByRole('button', { name: 'Outside action', exact: true });
  const expand = page.getByRole('button', { name: 'Expand preview', exact: true });
  await expect(expand).toBeInViewport();
  await expand.click();
  const collapse = page.getByRole('button', { name: 'Collapse preview', exact: true });
  await expect(collapse).toBeInViewport();
  await outside.click();
  await expect(page.getByRole('status').filter({ hasText: 'Outside actions: 1' })).toBeVisible();
  await expect(expand).toBeInViewport();
  await expand.focus();
  await page.keyboard.press('Enter');
  await expect(collapse).toBeInViewport();
  await page.keyboard.press('Escape');
  await expect(expand).toBeFocused();
});

test.describe('touch preview', () => {
  test.use({ hasTouch: true, viewport: { width: 1024, height: 800 } });

  test('an outside tap pages the release before dismissing the expanded preview', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(fixture.origin);
    await expect(page.getByRole('button', { name: /^Character 80\b/ })).toBeVisible();
    await scrollToPageEnd(page);
    await page.getByRole('button', { name: 'Next page', exact: true }).tap();
    await expect(page.getByRole('button', { name: /^Character 90\b/ })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Expand preview', exact: true })).toBeVisible();
  });
});

for (const width of [800, 1280]) {
  test(`preview opening preserves early zoom, pan and locate at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    const archive = page.getByRole('group', { name: 'The mountain archive, Installed', exact: true });
    const graph = page.getByLabel('Local configuration content and dependencies', { exact: true });

    for (const gesture of ['zoom', 'pan', 'locate', 'locate-then-zoom']) {
      await page.goto(fixture.origin);
      // Keep the opening in flight long enough for real input even on a busy runner.
      await graph.evaluate((canvas) => {
        document.addEventListener('transitionrun', function slowOpening(event) {
          if (!(event.target instanceof Element) || !event.target.contains(canvas)) return;
          for (const animation of event.target.getAnimations()) animation.updatePlaybackRate(0.1);
          document.removeEventListener('transitionrun', slowOpening);
        });
      });
      await archive.click();
      const opening = await graph.boundingBox();
      const before = await archive.boundingBox();
      if (!opening || !before) throw new Error('Opening preview geometry is unavailable');
      let panStartX = 0;
      let zoomStartWidth = before.width;

      if (gesture.startsWith('locate')) {
        await page.getByRole('button', { name: 'Locate selected content or dependency', exact: true }).focus();
        await page.keyboard.press('Enter');
        const located = await archive.boundingBox();
        if (!located) throw new Error('Located preview geometry is unavailable');
        zoomStartWidth = located.width;
      }
      if (gesture === 'zoom' || gesture === 'locate-then-zoom') {
        // Locator.click waits for the moving control to settle, missing the interruption.
        await page.getByRole('button', { name: 'Zoom in dependency view', exact: true }).focus();
        await page.keyboard.press('Enter');
      } else if (gesture === 'pan') {
        // Start in the unobstructed pane while its other edge is still moving.
        await page.mouse.move(opening.x + 3, opening.y + opening.height / 3);
        await page.mouse.down();
        await page.mouse.move(opening.x + 8, opening.y + opening.height / 3);
        const dragging = await archive.boundingBox();
        const draggingGraph = await graph.boundingBox();
        if (!dragging || !draggingGraph) throw new Error('Dragging preview geometry is unavailable');
        panStartX = dragging.x - draggingGraph.x;
        await page.mouse.move(opening.x + 63, opening.y + opening.height / 3, { steps: 3 });
        await page.mouse.up();
      }

      const afterGesture = await archive.boundingBox();
      const afterGestureGraph = await graph.boundingBox();
      if (!afterGesture || !afterGestureGraph) throw new Error('Adjusted preview geometry is unavailable');
      await page.evaluate(() => {
        for (const animation of document.getAnimations()) animation.updatePlaybackRate(1);
      });
      // Observe beyond both the inspector opening and the zoom animation: an eventual
      // assertion alone could pass on the user's first frame before a later resize reset it.
      await page.waitForTimeout(400);
      const settled = await archive.boundingBox();
      const settledGraph = await graph.boundingBox();
      if (!settled || !settledGraph) throw new Error('Settled preview geometry is unavailable');
      expect(Math.abs(settledGraph.width - opening.width) + Math.abs(settledGraph.height - opening.height))
        .toBeGreaterThan(10);
      if (gesture === 'zoom' || gesture === 'locate-then-zoom') {
        expect(settled.width).toBeGreaterThan(zoomStartWidth * 1.1);
      } else if (gesture === 'pan') {
        expect(afterGesture.x - afterGestureGraph.x).toBeGreaterThan(panStartX + 30);
        expect(settled.x - settledGraph.x).toBeCloseTo(afterGesture.x - afterGestureGraph.x, 0);
        expect(settled.y - settledGraph.y).toBeCloseTo(afterGesture.y - afterGestureGraph.y, 0);
      } else {
        expect(settled.x).toBeGreaterThanOrEqual(settledGraph.x);
        expect(settled.y).toBeGreaterThanOrEqual(settledGraph.y);
        expect(settled.x + settled.width).toBeLessThanOrEqual(settledGraph.x + settledGraph.width);
        expect(settled.y + settled.height).toBeLessThanOrEqual(settledGraph.y + settledGraph.height);
        expect(settled.width).toBeGreaterThan(before.width * 1.1);
      }
      await expect(page.getByRole('region', { name: 'The mountain archive', exact: true })).toBeVisible();
    }

    // Explicit fit restores the responsive overview after a manually chosen viewport.
    await page.getByRole('button', { name: 'Fit all dependencies', exact: true }).click();
    await page.setViewportSize({ width: width === 800 ? 1280 : 800, height: 900 });
    await page.waitForTimeout(400);
    await expect(archive).toBeInViewport({ ratio: 1 });
    await expect(page.getByRole('group', { name: 'Archive helpers, Installed', exact: true }))
      .toBeInViewport({ ratio: 1 });
  });

  test(`selected preview details paginate without clipping at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(fixture.origin);
    await page.getByRole('group', { name: 'The mountain archive, Installed', exact: true }).click();
    const inspector = page.getByRole('region', { name: 'The mountain archive', exact: true });
    const pager = inspector.getByRole('navigation', { name: 'The mountain archive entry pages' });
    await pager.getByRole('button', { name: 'Next page', exact: true }).click();
    await expect(inspector.getByRole('heading', { name: 'Character 01', exact: true })).toHaveCount(0);
    const previous = pager.getByRole('button', { name: 'Previous page', exact: true });
    await previous.focus();
    await page.keyboard.press('Enter');
    await expect(inspector.getByRole('heading', { name: 'Character 01', exact: true })).toBeInViewport();
    await expect(previous).toBeDisabled();
  });
}

test('the legend and minimap stay readable by expanding one at a time at 800×800', async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 800 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(fixture.origin);
  await page.getByRole('group', { name: 'The mountain archive, Installed', exact: true }).click();
  const graph = page.getByLabel('Local configuration content and dependencies', { exact: true });
  const minimap = page.getByLabel('Dependency minimap', { exact: true });
  await expect(minimap).toBeVisible();

  await page.getByText('Legend', { exact: true }).focus();
  await page.keyboard.press('Space');
  await expect(minimap).toBeHidden();
  for (const label of ['Dependency', 'Conflict', 'Warning', 'Needs attention']) {
    const explanation = graph.getByText(label, { exact: true });
    await expect(explanation).toBeInViewport();
    // Also verify that the visible text is not covered by another canvas control.
    await explanation.click({ trial: true });
  }

  const toggleMap = page.getByLabel('Toggle minimap', { exact: true });
  await toggleMap.focus();
  await page.keyboard.press('Space');
  await expect(minimap).toBeVisible();
  await expect(graph.getByText('Needs attention', { exact: true })).toBeHidden();
  await toggleMap.click();
  await expect(minimap).toBeHidden();
  await expect(page.getByText('Minimap', { exact: true })).toBeVisible();
});

test('an edge tooltip follows the pointer while retaining its details', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(fixture.origin);
  await expect(page.getByRole('group', { name: 'Archive helpers, Installed', exact: true })).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  const edge = page.getByRole('group', {
    name: 'Dependency: Archive helpers and DaoYuan core; Dependencies', exact: true,
  });
  const tooltip = page.getByRole('tooltip');
  await expect(async () => {
    const bounds = await edge.boundingBox();
    if (!bounds) throw new Error('The dependency edge has no bounds');
    await page.mouse.move(bounds.x + bounds.width / 4, bounds.y + bounds.height / 2);
    await expect(tooltip).toBeVisible();
  }).toPass();
  await expect(tooltip).toContainText('Archive helpers → DaoYuan core');
  const edgeBounds = await edge.boundingBox();
  const before = await tooltip.boundingBox();
  if (!before || !edgeBounds) throw new Error('The dependency tooltip has no bounds');
  const pointerX = edgeBounds.x + edgeBounds.width * 3 / 4;
  const pointerY = edgeBounds.y + edgeBounds.height / 2;
  await page.mouse.move(pointerX, pointerY);
  await expect.poll(async () => (await tooltip.boundingBox())!.x - before.x)
    .toBeCloseTo(edgeBounds.width / 2, 0);

  await expect(tooltip).toContainText('Archive helpers → DaoYuan core');
  await page.mouse.move(0, 0);
  await expect(tooltip).toHaveCount(0);
});

for (const width of [800, 1280]) {
  test(`preview selection settles after delayed details and failure at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const pending: Route[] = [];
    await page.route('**/fixture/node-detail?*', (route) => { pending.push(route); });
    await page.goto(`${fixture.origin}/?hold-details`);
    const archive = page.getByRole('group', { name: 'The mountain archive, Installed', exact: true });
    const helpers = page.getByRole('group', { name: 'Archive helpers, Installed', exact: true });
    const archiveInspector = page.getByRole('region', { name: 'The mountain archive', exact: true });
    const helpersInspector = page.getByRole('region', { name: 'Archive helpers', exact: true });
    await archive.click();
    await expect.poll(() => pending.length).toBe(1);
    await expect(page.getByRole('status').filter({ hasText: 'Loading details' })).toBeVisible();
    await helpers.focus();
    await page.keyboard.press('Enter');
    await expect.poll(() => pending.length).toBe(2);
    await pending[1]!.fulfill({ status: 200, body: '' });
    await expect(helpersInspector).toBeVisible();
    await pending[0]!.fulfill({ status: 200, body: '' });
    await expect(archiveInspector).toHaveCount(0);

    const graph = page.getByLabel('Local configuration content and dependencies', { exact: true });
    const bounds = await graph.boundingBox();
    if (!bounds) throw new Error('Dependency graph is unavailable');
    await graph.click({ position: { x: 3, y: bounds.height / 2 } });
    await expect(helpersInspector).toHaveCount(0);

    await archive.click();
    await expect.poll(() => pending.length).toBe(3);
    await pending[2]!.fulfill({ status: 503, body: '' });
    await expect(page.getByRole('alert').filter({ hasText: 'Details temporarily unavailable' })).toBeVisible();
    await helpers.focus();
    await page.keyboard.press('Enter');
    await expect.poll(() => pending.length).toBe(4);
    await pending[3]!.fulfill({ status: 200, body: '' });
    await expect(helpersInspector).toBeVisible();
    await expect(page.getByRole('alert').filter({ hasText: 'Details temporarily unavailable' })).toHaveCount(0);

    const beforeZoom = await helpers.boundingBox();
    await page.getByRole('button', { name: 'Zoom in dependency view', exact: true }).click();
    await expect.poll(async () => (await helpers.boundingBox())?.width ?? 0).toBeGreaterThan(beforeZoom?.width ?? 0);
    const beforePan = await helpers.boundingBox();
    await page.mouse.move(bounds.x + 3, bounds.y + bounds.height / 2);
    await page.mouse.down();
    await page.mouse.move(bounds.x + 43, bounds.y + bounds.height / 2, { steps: 4 });
    await page.mouse.up();
    await expect.poll(async () => (await helpers.boundingBox())?.x ?? 0).toBeGreaterThan(beforePan?.x ?? 0);
    await expect(helpersInspector).toBeVisible();
  });
}
