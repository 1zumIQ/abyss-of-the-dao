import { expect, test, type BrowserContext, type Locator, type Page } from '@playwright/test';

import { startEntryLayoutFixture } from './fixtures/entry-layout/server';
import type { StaticReactSpa } from '@daoyuan/config/testing/browser-fixture';
import {
  LONG_REGEX_SCRIPT_NAME as regexFixtureScriptName,
  LONG_REGEX_EXPRESSION as regexFixtureExpression,
  LONG_REGEX_REPLACEMENT as regexFixtureReplacement,
} from './fixtures/entry-layout/read-models';

let fixture: StaticReactSpa;
test.use({ isMobile: false, hasTouch: false, viewport: { width: 1600, height: 900 } });
test.beforeAll(async () => {
  fixture = await startEntryLayoutFixture();
});
test.afterAll(async () => { await fixture?.close(); });

const editedRegexSuffix = '地点';

function compilePattern(pattern: string): RegExp {
  const closingSlash = pattern.lastIndexOf('/');
  return new RegExp(pattern.slice(1, closingSlash), pattern.slice(closingSlash + 1));
}

async function openRegexFixture(context: BrowserContext) {
  const regexFixture = await startEntryLayoutFixture('long-regex');
  const page = await context.newPage();
  await page.goto(`${regexFixture.origin}/workshop/drafts/layout/entries`);
  await expect(page.getByRole('heading', { name: 'Content entries', exact: true })).toBeVisible();
  await expect(page.getByLabel('Script name', { exact: true })).toHaveValue(regexFixtureScriptName);
  await page.evaluate(() => document.fonts.ready);
  return { page, close: regexFixture.close, origin: regexFixture.origin };
}

async function openWorkspace(page: Page, listOnly = false) {
  await page.goto(`${fixture.origin}/workshop/drafts/layout/entries${listOnly ? '?list' : ''}`);
  await expect(page.getByRole('heading', { name: 'Content entries', exact: true })).toBeVisible();
  if (!listOnly) await expect(page.getByLabel("Worldbook name", { exact: true })).toHaveValue('条目 1');
  await page.evaluate(() => document.fonts.ready);
}

test.describe('tablet editor toolbar', () => {
  let scriptFixture: StaticReactSpa;
  test.beforeAll(async () => { scriptFixture = await startEntryLayoutFixture('script'); });
  test.afterAll(async () => { await scriptFixture.close(); });

  test('tablet editor toolbar follows the global header on scroll and resize', async ({ page }) => {
    await page.setViewportSize({ width: 800, height: 700 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(`${scriptFixture.origin}/workshop/drafts/layout/entries?topbar`);
    const section = page.getByRole('combobox', { name: 'Switch editor section' });
    const header = page.getByText('Workshop', { exact: true });
    await expect(section).toBeVisible();
    await page.evaluate(() => window.scrollTo(0, 500));
    await expect.poll(async () => (await header.boundingBox())?.y).toBeLessThan(0);
    await expect.poll(async () => (await section.boundingBox())?.y).toBeLessThan(30);
    await expect(page.getByRole('button', { name: 'No issues' })).toBeVisible();
    await expect(page.getByText('Saved', { exact: true }).first()).toBeVisible();

    await page.evaluate(() => window.scrollBy(0, -100));
    await expect.poll(async () => (await header.boundingBox())?.y).toBeGreaterThanOrEqual(0);
    await expect.poll(async () => (await section.boundingBox())?.y).toBeGreaterThan(70);
    const headerBox = await header.boundingBox();
    const sectionBox = await section.boundingBox();
    expect(sectionBox!.y).toBeGreaterThan(headerBox!.y + headerBox!.height);

    await page.evaluate(() => window.scrollBy(0, 100));
    await expect.poll(async () => (await section.boundingBox())?.y).toBeLessThan(30);
    await page.setViewportSize({ width: 1024, height: 700 });
    await expect(section).toBeHidden();
    await page.setViewportSize({ width: 800, height: 700 });
    await expect(section).toBeVisible();
    await expect.poll(async () => (await section.boundingBox())?.y).toBeGreaterThan(70);
    await page.setViewportSize({ width: 640, height: 700 });
    await expect(section).toBeHidden();
    await page.setViewportSize({ width: 641, height: 700 });
    await expect(section).toBeVisible();
    await expect.poll(async () => (await section.boundingBox())?.y).toBeGreaterThan(70);
  });

  test('tablet header and editor toolbar move without overlapping', async ({ page }) => {
    await page.setViewportSize({ width: 800, height: 700 });
    await page.goto(`${scriptFixture.origin}/workshop/drafts/layout/entries?topbar`);
    const header = page.getByText('Workshop', { exact: true });
    const section = page.getByRole('combobox', { name: 'Switch editor section' });
    await page.evaluate(() => window.scrollTo(0, 500));
    await expect.poll(async () => (await section.boundingBox())?.y).toBeLessThan(30);
    await page.evaluate(() => window.scrollBy(0, -100));
    await expect.poll(async () => (await section.boundingBox())?.y).toBeGreaterThan(70);

    for (const delta of [100, -100]) {
      const gaps = await page.evaluate(async ({ delta }) => {
        const header = document.querySelector('.c-topbar')!;
        const toolbar = document.querySelector('.c-ed-topbar')!;
        window.scrollBy(0, delta);
        const samples: number[] = [];
        const start = performance.now();
        while (performance.now() - start < 450) {
          await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
          samples.push(toolbar.getBoundingClientRect().top - header.getBoundingClientRect().bottom);
        }
        return samples;
      }, { delta });
      expect(gaps.length).toBeGreaterThan(0);
      expect(Math.min(...gaps)).toBeGreaterThanOrEqual(0);
      if (delta > 0) {
        await expect.poll(async () => (await section.boundingBox())?.y).toBeLessThan(30);
      } else {
        await expect.poll(async () => (await section.boundingBox())?.y).toBeGreaterThan(70);
      }
    }
    await expect(header).toBeVisible();
  });
});

test.describe('script entries', () => {
  let scriptFixture: StaticReactSpa;
  test.beforeAll(async () => { scriptFixture = await startEntryLayoutFixture('script'); });
  test.afterAll(async () => { await scriptFixture.close(); });
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(`${scriptFixture.origin}/workshop/drafts/layout/entries`);
    await expect(page.getByLabel('Script name', { exact: true })).toHaveValue('互动面板');
  });

  test('source editors and button controls stay within their layout rows', async ({ page }) => {
    for (const label of ['Code', 'Script data (JSON)']) {
      const editor = page.getByLabel(label, { exact: true });
      await expect(editor).toBeVisible();
      const editorBox = await editor.boundingBox();
      const fieldBox = await editor.locator('xpath=ancestor::*[@role="group"][1]').boundingBox();
      const headingBox = await page.getByText(label, { exact: true }).boundingBox();
      const uploadBox = await page.getByRole('button', {
        name: `Upload ${label === 'Code' ? 'JavaScript' : 'JSON'} file`,
        exact: true,
      }).boundingBox();
      expect(editorBox).not.toBeNull();
      expect(fieldBox).not.toBeNull();
      expect(headingBox).not.toBeNull();
      expect(uploadBox).not.toBeNull();
      expect(editorBox!.y).toBeGreaterThanOrEqual(fieldBox!.y);
      expect(editorBox!.y + editorBox!.height).toBeLessThanOrEqual(fieldBox!.y + fieldBox!.height + 1);
      expect(Math.abs(uploadBox!.y + uploadBox!.height / 2 - headingBox!.y - headingBox!.height / 2)).toBeLessThan(4);
    }
    const firstButton = page.getByLabel('Button 1 name', { exact: true });
    const nameBox = await firstButton.boundingBox();
    const dragBox = await page.getByRole('button', { name: 'Drag to reorder button 1', exact: true }).boundingBox();
    const visibleBox = await page.getByRole('checkbox', { name: 'Button 1 visible', exact: true }).boundingBox();
    const removeBox = await page.getByRole('button', { name: 'Remove button 1', exact: true }).boundingBox();
    expect(nameBox).not.toBeNull();
    expect(dragBox).not.toBeNull();
    expect(visibleBox).not.toBeNull();
    expect(removeBox).not.toBeNull();
    const centerY = (box: Readonly<{ y: number; height: number }>) => box.y + box.height / 2;
    expect(Math.abs(centerY(nameBox!) - centerY(dragBox!))).toBeLessThan(4);
    expect(Math.abs(centerY(nameBox!) - centerY(visibleBox!))).toBeLessThan(4);
    expect(Math.abs(centerY(nameBox!) - centerY(removeBox!))).toBeLessThan(4);
    const showButtonsBox = await page.getByText('Show buttons', { exact: true }).boundingBox();
    const showButtonsToggleBox = await page.getByRole('checkbox', { name: 'Show buttons', exact: true }).boundingBox();
    const addButtonBox = await page.getByRole('button', { name: 'Add button', exact: true }).boundingBox();
    expect(showButtonsBox).not.toBeNull();
    expect(showButtonsToggleBox).not.toBeNull();
    expect(addButtonBox).not.toBeNull();
    expect(Math.abs(centerY(showButtonsBox!) - centerY(showButtonsToggleBox!))).toBeLessThan(4);
    expect(Math.abs(centerY(showButtonsBox!) - centerY(addButtonBox!))).toBeLessThan(4);
  });

  test('mobile script controls use compact shared heights', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const viewControl = page.getByRole('group', { name: 'Author notes view', exact: true });
    const viewControlBox = await viewControl.boundingBox();
    const sourceViewBox = await viewControl.getByRole('button', { name: 'Source', exact: true }).boundingBox();
    const mobileAddButtonBox = await page.getByRole('button', { name: 'Add button', exact: true }).boundingBox();
    expect(viewControlBox).not.toBeNull();
    expect(sourceViewBox).not.toBeNull();
    expect(mobileAddButtonBox).not.toBeNull();
    expect(viewControlBox!.height).toBe(36);
    expect(sourceViewBox!.height).toBe(28);
    expect(mobileAddButtonBox!.height).toBe(36);
    const readonlySummaryBox = await page.locator('details')
      .filter({ hasText: 'View entry data (read-only)' })
      .locator('summary')
      .boundingBox();
    expect(readonlySummaryBox).not.toBeNull();
    expect(readonlySummaryBox!.height).toBeGreaterThanOrEqual(36);
    expect(readonlySummaryBox!.height).toBeLessThan(40);
    await expect(page.getByRole('button', { name: 'Drag to reorder button 1', exact: true })).toBeVisible();
    await expect(page.getByRole('checkbox', { name: 'Button 1 visible', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Remove button 1', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Add button', exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });

  test('button handles support drag reordering', async ({ page }) => {
    await expect(page.getByRole('button', { name: 'Drag to reorder button 1' })).toBeEnabled();
    const dragHandle = page.getByRole('button', { name: 'Drag to reorder button 1' });
    const dragTarget = page.getByLabel('Button 2 name');
    await dragHandle.scrollIntoViewIfNeeded();
    const sourceBox = await dragHandle.boundingBox();
    const targetBox = await dragTarget.boundingBox();
    if (!sourceBox || !targetBox) throw new Error('Button sort geometry is unavailable');
    await page.mouse.move(sourceBox.x + sourceBox.width / 2, sourceBox.y + sourceBox.height / 2);
    await page.mouse.down();
    await page.mouse.move(sourceBox.x + sourceBox.width / 2, sourceBox.y + sourceBox.height / 2 + 10, { steps: 4 });
    await page.mouse.move(targetBox.x + targetBox.width / 2, targetBox.y + targetBox.height / 2, { steps: 12 });
    await page.mouse.up();
    await expect(page.getByLabel('Button 1 name')).toHaveValue('Open character sheet');
    await expect(page.getByLabel('Button 2 name')).toHaveValue('Roll initiative');
  });

  test('button handles support keyboard reordering', async ({ page }) => {
    const handle = page.getByRole('button', { name: 'Drag to reorder button 1' });
    await handle.scrollIntoViewIfNeeded();
    await handle.focus();
    await expect(handle).toBeFocused();
    await handle.press('Space');
    const announcement = page.locator('[role="status"]').filter({ hasText: 'Button 1 name' });
    await expect(announcement).toContainText('moved to the position');
    await page.keyboard.press('ArrowDown');
    await expect(announcement).toContainText('position of Button 2 name');
    await page.keyboard.press('Space');
    await expect(announcement).toContainText('dropped at the position of Button 2 name');
    await expect(page.getByLabel('Button 1 name')).toHaveValue('Open character sheet');
    await expect(page.getByLabel('Button 2 name')).toHaveValue('Roll initiative');
  });

  test('source files replace valid text and preserve existing content on invalid files', async ({ page }) => {
    await page.getByRole('button', { name: 'Upload JavaScript file', exact: true }).click();
    await expect(page.getByRole('dialog', { name: 'Upload JavaScript', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Drop a JavaScript file here', exact: true })).toBeVisible();
    await page.getByLabel('Select JavaScript file').setInputFiles({
      name: 'panel.js', mimeType: 'text/javascript', buffer: Buffer.from('eventOn(tavern_events.MESSAGE_SENT, () => setVariables({ count: 2 }));'),
    });
    await expect(page.getByLabel('Code', { exact: true })).toContainText('setVariables');
    await expect(page.getByRole('dialog')).toBeHidden();
    await page.getByRole('button', { name: 'Upload JSON file', exact: true }).click();
    await page.getByLabel('Select JSON file').setInputFiles({
      name: 'data.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ count: 2, theme: 'dawn' })),
    });
    await expect(page.getByLabel('Script data (JSON)', { exact: true })).toContainText('dawn');
    await page.getByText('View entry data (read-only)', { exact: true }).click();
    const entryData = page.locator('details').filter({ hasText: 'View entry data (read-only)' });
    await expect(entryData).toContainText('"theme": "dawn"');
    await page.getByText('View entry data (read-only)', { exact: true }).click();

    await page.getByRole('button', { name: 'Upload JSON file', exact: true }).click();
    await page.getByLabel('Select JSON file').setInputFiles({
      name: 'invalid.json', mimeType: 'application/json', buffer: Buffer.from('[]'),
    });
    await expect(page.getByText('Enter a JSON object. Invalid JSON is not saved.')).toBeVisible();
    await expect(page.getByLabel('Script data (JSON)', { exact: true })).toContainText('dawn');
    await page.getByText('View entry data (read-only)', { exact: true }).click();
    await expect(entryData).toContainText('"theme": "dawn"');
    await page.getByText('View entry data (read-only)', { exact: true }).click();

    await page.getByRole('button', { name: 'Upload JavaScript file', exact: true }).click();
    await page.getByLabel('Select JavaScript file').setInputFiles({ name: 'empty.js', mimeType: 'text/javascript', buffer: Buffer.alloc(0) });
    await expect(page.getByRole('alert').filter({ hasText: 'empty or exceeds' })).toBeVisible();
    await expect(page.getByLabel('Code', { exact: true })).toContainText('setVariables');
  });
});

function entryButton(page: Page, number: number) {
  return page.getByRole('region', { name: "Worldbook and character order", exact: true })
    .getByRole('button', { name: `Worldbook 条目 ${number}`, exact: true });
}

async function scrollEntryListToEnd(page: Page) {
  const last = entryButton(page, 36);
  // Viewport changes can resize the pane after the initial layout frame. Reach
  // its final scroll end, rather than the end of its previous height.
  await waitForStableEntryGeometry(last);
  const hasIndependentScroller = await last.evaluate((button) => {
    for (let ancestor = button.parentElement; ancestor; ancestor = ancestor.parentElement) {
      if (/auto|scroll/u.test(getComputedStyle(ancestor).overflowY)
        && ancestor.scrollHeight > ancestor.clientHeight) {
        ancestor.scrollTop = ancestor.scrollHeight;
        return true;
      }
    }
    return false;
  });
  expect(hasIndependentScroller, 'desktop entries should scroll independently of the long detail').toBe(true);
  await waitForStableEntryGeometry(last);
  return last;
}

async function expectFullyReachable(button: Locator) {
  await expect.poll(() => button.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    const viewport = { top: 0, bottom: innerHeight, left: 0, right: innerWidth };
    const clips = [viewport];
    for (let ancestor = element.parentElement; ancestor; ancestor = ancestor.parentElement) {
      if (/auto|scroll|hidden|clip/u.test(getComputedStyle(ancestor).overflowY)) {
        clips.push(ancestor.getBoundingClientRect());
      }
    }
    const contained = clips.every((clip) => rect.top >= clip.top && rect.bottom <= clip.bottom
      && rect.left >= clip.left && rect.right <= clip.right);
    const target = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
    return contained && ((element instanceof HTMLButtonElement && element.disabled)
      || target === element || element.contains(target));
  }), 'the final entry must be fully visible and clickable without moving the outer page').toBe(true);
}

async function waitForStableEntryGeometry(button: Locator) {
  await button.evaluate((element) => new Promise<void>((resolve, reject) => {
    let previous = '';
    let unchangedSince = performance.now();
    const started = performance.now();
    const sample = () => {
      const rectangles = [];
      for (let ancestor: HTMLElement | null = element as HTMLElement; ancestor; ancestor = ancestor.parentElement) {
        const rect = ancestor.getBoundingClientRect();
        rectangles.push([rect.x, rect.y, rect.width, rect.height, ancestor.scrollTop, ancestor.scrollHeight]);
      }
      const signature = JSON.stringify([scrollX, scrollY, innerWidth, innerHeight, rectangles]);
      if (signature !== previous) {
        previous = signature;
        unchangedSince = performance.now();
      } else if (performance.now() - unchangedSince >= 160) {
        resolve();
        return;
      }
      if (performance.now() - started >= 2_000) {
        reject(new Error('Entry geometry did not settle after viewport or document scroll changed'));
        return;
      }
      requestAnimationFrame(sample);
    };
    requestAnimationFrame(sample);
  }));
}

async function inspectFinalEntryGeometry(page: Page) {
  const last = entryButton(page, 36);
  const detail = await last.evaluate((element) => {
    const rect = (target: Element) => {
      const value = target.getBoundingClientRect();
      return { top: value.top, bottom: value.bottom, left: value.left, right: value.right, width: value.width, height: value.height };
    };
    const clips = [{ top: 0, bottom: innerHeight, left: 0, right: innerWidth }];
    let pane: null | { rect: ReturnType<typeof rect>; clientHeight: number; scrollHeight: number; scrollTop: number } = null;
    for (let ancestor = element.parentElement; ancestor; ancestor = ancestor.parentElement) {
      if (/auto|scroll|hidden|clip/u.test(getComputedStyle(ancestor).overflowY)) clips.push(rect(ancestor));
      if (!pane && /auto|scroll/u.test(getComputedStyle(ancestor).overflowY)) {
        pane = { rect: rect(ancestor), clientHeight: ancestor.clientHeight, scrollHeight: ancestor.scrollHeight, scrollTop: ancestor.scrollTop };
      }
    }
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    const texts: Array<{ text: string; top: number; bottom: number; fullyVisible: boolean }> = [];
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = node.textContent?.trim();
      if (!text) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      for (const bound of range.getClientRects()) {
        texts.push({ text, top: bound.top, bottom: bound.bottom, fullyVisible: clips.every((clip) => bound.top >= clip.top && bound.bottom <= clip.bottom) });
      }
    }
    return { button: rect(element), pane, clips, texts, outerScrollY: scrollY, viewportHeight: innerHeight };
  });
  const row = await page.getByRole('listitem').filter({ has: page.getByRole('button', { name: 'Worldbook 条目 36', exact: true }) }).boundingBox();
  const controls = await Promise.all(["Drag to reorder 条目 36", 'Move 条目 36 up', 'Move 条目 36 down'].map(async (name) => ({
    name,
    bounds: await page.getByRole('button', { name, exact: true }).boundingBox(),
  })));
  const header = await page.getByRole('banner', { name: 'Workshop navigation', exact: true }).boundingBox();
  const title = await page.getByRole('heading', { name: 'Content entries', exact: true }).boundingBox();
  return { ...detail, row, controls, header, title };
}

async function expectFinalEntryVisible(page: Page) {
  const last = entryButton(page, 36);
  await waitForStableEntryGeometry(last);
  await expectFullyReachable(last);
  for (const name of ["Drag to reorder 条目 36", 'Move 条目 36 up', 'Move 条目 36 down']) {
    await expectFullyReachable(page.getByRole('button', { name, exact: true }));
  }
  const geometry = await inspectFinalEntryGeometry(page);
  expect(geometry.texts.every((text) => text.fullyVisible), 'the final entry label and type must not be clipped').toBe(true);
  expect(geometry.row).not.toBeNull();
  expect(geometry.pane).not.toBeNull();
  expect(geometry.row!.y + geometry.row!.height, 'the final row must retain visible space below it').toBeLessThan(geometry.pane!.rect.bottom);
  return geometry;
}

async function interceptEntryReads(page: Page) {
  let finishRead: (() => void) | null = null;
  await page.route('**/workshop/api/drafts/*/entries/*', async (route) => {
    // Delay the real fixture read, preserving its response and production decode.
    const response = await route.fetch();
    await new Promise<void>((resolve) => { finishRead = resolve; });
    await route.fulfill({ response });
  });
  return async () => {
    await expect.poll(() => finishRead !== null).toBe(true);
    finishRead!();
    finishRead = null;
  };
}

async function expectHeaderAlignment(page: Page) {
  const workspace = page.getByRole('region', { name: 'Content entries', exact: true });
  const title = page.getByRole('heading', { name: 'Content entries', exact: true });
  const action = page.getByRole('button', { name: "Import Tavern JSON", exact: true });
  const [workspaceBox, titleBox, actionBox] = await Promise.all([
    workspace.boundingBox(), title.boundingBox(), action.boundingBox(),
  ]);
  expect(workspaceBox).not.toBeNull();
  expect(titleBox).not.toBeNull();
  expect(actionBox).not.toBeNull();
  expect(Math.abs(actionBox!.x + actionBox!.width - workspaceBox!.x - workspaceBox!.width)).toBeLessThan(2);
  expect(Math.abs(titleBox!.y + titleBox!.height / 2 - actionBox!.y - actionBox!.height / 2)).toBeLessThan(2);
}

test('entry header keeps the import action at the right edge and centered with the title', async ({ page }) => {
  await openWorkspace(page);
  await expectHeaderAlignment(page);
  await page.screenshot({ path: test.info().outputPath('desktop-header.png') });
  await page.getByRole('button', { name: "Bulk selection", exact: true }).click();
  await expect(page.getByRole('button', { name: "Import Tavern JSON", exact: true })).toBeHidden();
  await page.getByRole('button', { name: "Exit bulk selection", exact: true }).click();
  await expectHeaderAlignment(page);
});

test('entry header keeps the import action in the title row on mobile', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openWorkspace(page, true);
  await expectHeaderAlignment(page);
  await page.screenshot({ path: test.info().outputPath('mobile-header.png') });
});

test('the final entry remains reachable with long details, loading skeletons, scrolling, and a shorter viewport', async ({ page }) => {
  await openWorkspace(page);
  const finishRead = await interceptEntryReads(page);
  for (const [index, number] of [36, 35].entries()) {
    await page.evaluate((sticky) => window.scrollTo(0, sticky ? innerHeight / 2 : 0), index > 0);
    await scrollEntryListToEnd(page);
    await expectFinalEntryVisible(page);
    await page.screenshot({ path: test.info().outputPath(index === 0 ? 'desktop-initial.png' : 'desktop-sticky.png') });
    await entryButton(page, number).click();
    await expect(page.getByRole('status').filter({ hasText: "Loading entry…" })).toBeVisible();
    await scrollEntryListToEnd(page);
    await expectFinalEntryVisible(page);
    await finishRead();
    await expect(page.getByLabel("Worldbook name", { exact: true })).toHaveValue(`条目 ${number}`);
    await scrollEntryListToEnd(page);
    await expectFinalEntryVisible(page);
  }
  await page.setViewportSize({ width: 1600, height: 600 });
  await scrollEntryListToEnd(page);
  await expectFinalEntryVisible(page);
  await page.evaluate(() => window.scrollTo(0, 0));
  await scrollEntryListToEnd(page);
  const geometry = await expectFinalEntryVisible(page);
  await test.info().attach('short-final-geometry', { body: JSON.stringify(geometry, null, 2), contentType: 'application/json' });
  await page.screenshot({ path: test.info().outputPath('desktop-short.png') });
});

test.describe('long regex expressions', () => {
  test('the match expression stays inside its field and scrolls to both ends', async ({ context }) => {
    const { page, close } = await openRegexFixture(context);
    try {
      const article = page.getByRole('article', { name: regexFixtureScriptName, exact: true });
      const expression = page.getByRole('textbox', { name: 'Match expression', exact: true });
      const field = article.getByRole('group').filter({ has: expression });

      for (const viewport of [
        { width: 1600, height: 900, label: 'desktop' },
        { width: 1440, height: 900, label: 'laptop' },
        { width: 1024, height: 900, label: 'compact' },
        { width: 390, height: 700, label: 'narrow' },
      ]) {
        await page.setViewportSize({ width: viewport.width, height: viewport.height });
        await waitForStableEntryGeometry(article);
        const layout = await field.evaluate((element) => {
          const viewportRect = { left: 0, right: innerWidth };
          const fieldRect = element.getBoundingClientRect();
          const panel = element.closest('article')!.getBoundingClientRect();
          return {
            field: { left: fieldRect.left, right: fieldRect.right },
            panel: { left: panel.left, right: panel.right },
            viewport: viewportRect,
          };
        });
        // The workshop shell clips horizontal overflow at narrow widths, so
        // document scrollWidth is not a reliable containment oracle. Compare
        // the field and panel bounds directly instead.
        expect(layout.field.left, `${viewport.label}: field starts inside the panel`).toBeGreaterThanOrEqual(layout.panel.left - 1);
        expect(layout.field.right, `${viewport.label}: field ends inside the panel`).toBeLessThanOrEqual(layout.panel.right + 1);
        expect(layout.panel.right, `${viewport.label}: panel stays inside the viewport`).toBeLessThanOrEqual(layout.viewport.right + 1);

        await expression.click();
        await page.keyboard.press('ControlOrMeta+End');
        const end = await expression.evaluate(async (element) => {
          const scroller = (() => {
            for (let ancestor = element.parentElement; ancestor; ancestor = ancestor.parentElement) {
              if (/auto|scroll/u.test(getComputedStyle(ancestor).overflowX)) return ancestor;
            }
            return null;
          })();
          // CodeMirror measures the caret after the keydown handler requests
          // scrollIntoView, so wait for the resulting frame before reading it.
          await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
          const selection = document.getSelection();
          const range = selection?.rangeCount ? selection.getRangeAt(0) : null;
          const caret = range?.getBoundingClientRect() ?? null;
          return {
            caretRight: caret?.right ?? null,
            viewportRight: scroller?.getBoundingClientRect().right ?? null,
            scrollLeft: scroller?.scrollLeft ?? null,
            scrollWidth: scroller?.scrollWidth ?? null,
            clientWidth: scroller?.clientWidth ?? null,
          };
        });
        expect(end.caretRight, `${viewport.label}: the end caret is laid out`).not.toBeNull();
        expect(end.viewportRight, `${viewport.label}: the editor keeps an internal horizontal scroller`).not.toBeNull();
        expect(end.scrollLeft, `${viewport.label}: the editor scrolls toward the end`).toBeGreaterThan(0);
        expect(end.scrollWidth!, `${viewport.label}: the expression overflows the editor internally`).toBeGreaterThan(end.clientWidth!);
        expect(end.caretRight!, `${viewport.label}: the end caret stays within the visible editor`).toBeLessThanOrEqual(end.viewportRight! + 1);

        await page.keyboard.press('ControlOrMeta+Home');
        const start = await expression.evaluate(async (element) => {
          const scroller = (() => {
            for (let ancestor = element.parentElement; ancestor; ancestor = ancestor.parentElement) {
              if (/auto|scroll/u.test(getComputedStyle(ancestor).overflowX)) return ancestor;
            }
            return null;
          })();
          await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
          const selection = document.getSelection();
          const range = selection?.rangeCount ? selection.getRangeAt(0) : null;
          const caret = range?.getBoundingClientRect() ?? null;
          return {
            caretLeft: caret?.left ?? null,
            caretRight: caret?.right ?? null,
            viewportLeft: scroller?.getBoundingClientRect().left ?? null,
            scrollLeft: scroller?.scrollLeft ?? null,
          };
        });
        expect(start.caretLeft, `${viewport.label}: the beginning caret is reachable`).not.toBeNull();
        expect(start.caretRight, `${viewport.label}: the beginning caret is reachable`).not.toBeNull();
        expect(start.scrollLeft, `${viewport.label}: the editor scrolls back toward the beginning`)
          .toBeLessThan(end.scrollLeft!);
        expect(start.viewportLeft, `${viewport.label}: the beginning caret stays within the visible editor`).not.toBeNull();
        expect(start.caretLeft!, `${viewport.label}: the beginning caret is not clipped`)
          .toBeGreaterThanOrEqual(start.viewportLeft! - 1);
      }
    } finally {
      await close();
    }
  });

  test('copying and editing preserve the exact expression bytes', async ({ context }) => {
    const { page, close, origin } = await openRegexFixture(context);
    try {
      await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin });
      const article = page.getByRole('article', { name: regexFixtureScriptName, exact: true });
      const expression = article.getByRole('textbox', { name: 'Match expression', exact: true });

      await expression.click();
      await page.keyboard.press('ControlOrMeta+A');
      await page.keyboard.press('ControlOrMeta+C');
      await expect.poll(() => page.evaluate(() => navigator.clipboard.readText()))
        .toBe(regexFixtureExpression);
      // The reported pattern uses Annex B syntax, valid with `g` flags.
      expect(() => compilePattern(regexFixtureExpression)).not.toThrow();

      await page.keyboard.press('ControlOrMeta+End');
      await page.keyboard.type(editedRegexSuffix);
      await page.keyboard.press('ControlOrMeta+A');
      await page.keyboard.press('ControlOrMeta+C');
      await expect.poll(() => page.evaluate(() => navigator.clipboard.readText()))
        .toBe(`${regexFixtureExpression}${editedRegexSuffix}`);

      await page.route('**/workshop/api/drafts/*/entries/*', async (route) => {
        if (route.request().method() !== 'PUT') {
          await route.abort();
          return;
        }
        await route.fulfill({
          status: 200,
          contentType: 'application/json; charset=utf-8',
          body: JSON.stringify({
            schemaVersion: 1,
            data: { draftId: '019f7920-0000-7000-8000-000000000001', revision: 2, changed: true, payloadBytes: 1 },
          }),
        });
      });
      const saved = page.waitForRequest((request) => (
        request.method() === 'PUT' && /\/workshop\/api\/drafts\/[^/]+\/entries\/[^/]+$/u.test(request.url())
      ));
      await page.getByRole('button', { name: 'Save changes now', exact: true }).click();
      const body = (await (await saved).postDataJSON()) as {
        schemaVersion: number;
        data: { entry: { type: string; content: { findRegex: string; replaceString: string } } };
      };
      expect(body.schemaVersion).toBe(2);
      expect(body.data.entry.type).toBe('regex');
      expect(body.data.entry.content.findRegex).toBe(`${regexFixtureExpression}${editedRegexSuffix}`);
      expect(body.data.entry.content.replaceString).toBe(regexFixtureReplacement);
    } finally {
      await close();
    }
  });
});

test('narrow screens can reach the final entry and return from its detail to the list', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 700 });
  await openWorkspace(page, true);
  const finishRead = await interceptEntryReads(page);
  const last = entryButton(page, 36);
  await last.scrollIntoViewIfNeeded();
  const lastBox = await last.boundingBox();
  expect(lastBox).not.toBeNull();
  expect(lastBox!.height).toBe(36);
  await expectFullyReachable(last);
  await page.screenshot({ path: test.info().outputPath('mobile-list-end.png') });
  await last.click();
  await expect(page.getByRole('status').filter({ hasText: "Loading entry…" })).toBeVisible();
  await finishRead();
  await expect(page.getByLabel("Worldbook name", { exact: true })).toHaveValue('条目 36');
  await expect(last).toBeHidden();
  await page.screenshot({ path: test.info().outputPath('mobile-detail.png') });
  await page.getByRole('button', { name: "Back", exact: true }).click();
  await last.scrollIntoViewIfNeeded();
  await expectFullyReachable(last);
  await expect(page.getByLabel("Worldbook name", { exact: true })).toBeHidden();
});
