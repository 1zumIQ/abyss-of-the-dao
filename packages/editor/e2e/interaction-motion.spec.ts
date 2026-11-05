import { expect, test } from '@playwright/test';

import { compileFixtureStyles, startStaticReactSpa, type StaticReactSpa } from '@daoyuan/config/testing/browser-fixture';

let fixture: StaticReactSpa;
test.beforeAll(async () => {
  fixture = await startStaticReactSpa({
    directory: new URL('./fixtures/interaction-motion/', import.meta.url),
    conditions: ['cloudflare', 'style'],
    compiledStyles: await compileFixtureStyles(new URL('./fixtures/styles.css', import.meta.url)),
  });
});
test.afterAll(async () => { await fixture?.close(); });

test.describe('mobile dashboard filters', () => {
  test.use({ isMobile: true, hasTouch: true });

  test('mobile dashboard keeps filters compact and preserves selections and focus', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${fixture.origin}/?mobile-shell`);
    const settings = page.getByRole('button', { name: 'Open filters and settings', exact: true });
    await settings.click();
    const menu = page.getByRole('menu');
    await expect(menu.getByRole('menuitem', { name: 'Filters', exact: true })).toBeVisible();
    await expect(menu.getByRole('menuitem', { name: 'Settings', exact: true })).toBeVisible();
    await expect(menu.getByText('Publication status')).toHaveCount(0);
    await menu.getByRole('menuitem', { name: 'Filters', exact: true }).click();

    const drawer = page.getByRole('dialog', { name: 'Filters and sorting', exact: true });
    await expect(drawer).toBeVisible();
    await expect(menu).toHaveCount(0);
    const types = drawer.getByRole('group', { name: 'Package type', exact: true });
    await expect(drawer).toBeFocused();
    const reset = drawer.getByRole('button', { name: 'Reset conditions', exact: true });
    await expect(reset).toBeDisabled();
    await types.getByRole('button', { name: 'Official DLC', exact: true }).click();
    await expect(types.getByRole('button', { name: 'Official DLC', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(drawer.getByRole('button', { name: 'Show works (1)', exact: true })).toBeVisible();
    await types.getByRole('button', { name: 'All types', exact: true }).click();

    const status = drawer.getByRole('combobox', { name: 'Publication status', exact: true });
    await status.click();
    const statuses = page.getByRole('listbox');
    await expect(statuses.getByRole('option')).toHaveCount(10);
    await statuses.getByRole('option', { name: 'Rejected', exact: true }).click();
    await expect(status).toHaveText('Rejected');
    await drawer.getByRole('button', { name: 'By name', exact: true }).click();
    await drawer.getByRole('button', { name: 'Show works (1)', exact: true }).click();
    await expect(drawer).toHaveCount(0);
    await expect(settings).toBeFocused();
    await expect(page.getByRole('heading', { level: 3 })).toHaveText(['Birch']);

    await settings.click();
    await page.getByRole('menuitem', { name: 'Filters', exact: true }).click();
    await expect(status).toHaveText('Rejected');
    await expect(drawer.getByRole('button', { name: 'By name', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await reset.click();
    await expect(status).toHaveText('All statuses');
    await expect(reset).toBeDisabled();
    await expect(drawer.getByRole('button', { name: 'By name', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await drawer.getByRole('button', { name: 'Show works (3)', exact: true }).click();
    await expect(page.getByRole('heading', { level: 3 })).toHaveText(['Aster', 'Birch', 'Zinnia']);

    await settings.click();
    await page.getByRole('menuitem', { name: 'Filters', exact: true }).click();
    await types.getByRole('button', { name: 'MOD', exact: true }).click();
    await page.keyboard.press('Escape');
    await expect(drawer).toHaveCount(0);
    await expect(settings).toBeFocused();
    await settings.click();
    await page.getByRole('menuitem', { name: 'Reset conditions', exact: true }).click();
    await expect(page.getByRole('heading', { level: 3 })).toHaveText(['Aster', 'Birch', 'Zinnia']);
  });

  test('mobile dashboard filters fit a short viewport with large Chinese text', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 568 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(`${fixture.origin}/?mobile-shell&locale=zh`);
    await page.evaluate(() => {
      document.documentElement.style.fontSize = '20px';
      document.documentElement.dataset.theme = 'light';
    });
    await page.getByRole('button', { name: '打开筛选与设置菜单', exact: true }).tap();
    await page.getByRole('menuitem', { name: '筛选', exact: true }).tap();
    const drawer = page.getByRole('dialog', { name: '筛选与排序', exact: true });
    await expect(drawer).toBeVisible();
    const results = drawer.getByRole('button', { name: '查看作品（3）', exact: true });
    await expect(results).toBeInViewport();
    const status = drawer.getByRole('combobox', { name: '发布状态', exact: true });
    await status.tap();
    await page.getByRole('option', { name: '已移除', exact: true }).tap();
    await expect(drawer.getByRole('button', { name: '查看作品（0）', exact: true })).toBeInViewport();
    await drawer.getByRole('button', { name: '重置条件', exact: true }).click();
    await results.click();
    await expect(page.getByRole('heading', { level: 3 })).toHaveText(['Zinnia', 'Aster', 'Birch']);
  });
});

test('README adopts an external section update in the current view', async ({ page }) => {
  await page.goto(`${fixture.origin}/?readme&external-update`);
  const source = page.getByRole('textbox', { name: 'README Markdown source' });
  await expect(source).toContainText('Keep this text');

  await page.getByRole('button', { name: 'Replace README externally' }).click();

  await expect(source).toContainText('The editor adopted this value.');
});

test('README shows its section save failure after autosave', async ({ page }) => {
  test.setTimeout(30_000);
  await page.route('**/workshop/api/drafts/*/readme', async (route) => {
    await route.fulfill({
      status: 500,
      json: {
        schemaVersion: 1,
        error: { code: 'INTERNAL_ERROR', message: 'save failed' },
      },
    });
  });
  await page.goto(`${fixture.origin}/?readme`);

  await page.getByRole('textbox', { name: 'README Markdown source' }).fill('X'.repeat(55));

  await expect(page.getByRole('button', { name: 'View README save error' }))
    .toBeVisible({ timeout: 15_000 });
});

test('desktop dashboard aligns mixed publication progress with the current status heading', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`${fixture.origin}/?mixed-status`);

  const works = page.getByRole('region', { name: 'Works', exact: true });
  const currentStatusHeading = page.getByText('Current status', { exact: true });
  const publishedProgress = works.getByRole('list', { name: 'Publication progress: Published', exact: true });
  const draftProgress = works.getByRole('list', { name: 'Publication progress: Draft', exact: true });
  await expect(publishedProgress).toBeVisible();
  await expect(draftProgress).toBeVisible();

  for (const width of [1440, 1152]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(currentStatusHeading).toBeVisible();
    const headingBounds = await currentStatusHeading.boundingBox();
    for (const progress of [publishedProgress, draftProgress]) {
      const progressBounds = await progress.boundingBox();
      expect(Math.abs(progressBounds!.x - headingBounds!.x)).toBeLessThan(2);
    }
    const version = await works.getByText('v2.4.0-rc.1+workshop.preview', { exact: true }).boundingBox();
    const updated = await works.locator('time[datetime="2026-07-19T01:00:00.000Z"]').boundingBox();
    expect(version!.x + version!.width).toBeLessThan(updated!.x);
  }
});

for (const reducedMotion of ['no-preference', 'reduce'] as const) {
  test(`dashboard keeps the latest filters and search focus (${reducedMotion})`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion });
    await page.goto(fixture.origin);
    // The filter menu is modal for accessibility while the visible results update behind it.
    const headings = page.getByRole('heading', { level: 3, includeHidden: true });
    await expect(headings).toHaveText(['Zinnia', 'Aster', 'Birch']);
    await page.getByRole('button', { name: /^Filters and sorting/ }).click();
    await page.getByRole('menuitemradio', { name: 'By name', exact: true }).click();
    await expect(headings).toHaveText(['Aster', 'Birch', 'Zinnia']);
    await page.getByRole('menuitemradio', { name: 'Recently updated', exact: true }).click();
    await expect(headings).toHaveText(['Zinnia', 'Aster', 'Birch']);
    await page.getByRole('menuitemradio', { name: 'Official DLC', exact: true }).click();
    await expect(headings).toHaveText(['Aster']);
    await page.getByRole('menuitemradio', { name: 'All types', exact: true }).click();
    await page.getByRole('menuitemradio', { name: 'Rejected', exact: true }).click();
    await expect(headings).toHaveText(['Birch']);
    await page.getByRole('menuitemradio', { name: 'All statuses', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Done', exact: true }).click();

    const search = page.getByRole('searchbox', { name: 'Search works' });
    await search.fill('Zinnia');
    await search.fill('missing');
    await search.fill('Aster');
    await expect(search).toHaveValue('Aster');
    await expect(search).toBeFocused();
    await expect(headings).toHaveText(['Aster']);
    await search.fill('missing');
    await expect(page.getByText('No matching works', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Clear filters', exact: true }).click();
    await expect(headings).toHaveText(['Zinnia', 'Aster', 'Birch']);
    const dlc = page.getByRole('group', { name: 'Select a statistic to filter your works' }).getByRole('button', { name: /DLC/ });
    await dlc.click();
    await expect(headings).toHaveText(['Aster']);
    await dlc.click();
    await expect(headings).toHaveText(['Zinnia', 'Aster', 'Birch']);
    await page.getByRole('button', { name: 'More actions for Aster' }).click();
    await expect(page.getByRole('menuitem', { name: 'Delete work' })).toBeVisible();
  });

  test(`dashboard separates departing visuals from current results (${reducedMotion})`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion });
    await page.goto(fixture.origin);
    const headings = page.getByRole('heading', { level: 3 });
    const visualHeadings = page.getByRole('heading', { level: 3, includeHidden: true });
    const search = page.getByRole('searchbox', { name: 'Search works' });
    await expect(headings).toHaveText(['Zinnia', 'Aster', 'Birch']);
    const works = page.getByRole('region', { name: 'Works', exact: true });
    const retained = page.getByRole('heading', { name: 'Aster', exact: true });
    const initialTable = await works.boundingBox();
    const initialRow = await retained.boundingBox();
    if (!initialTable || !initialRow) throw new Error('The work list has no visible bounds');

    // Hold the browser timeline so an exit cannot finish before its visible phase is checked.
    const timeline = await page.context().newCDPSession(page);
    await timeline.send('Animation.enable');
    await timeline.send('Animation.setPlaybackRate', { playbackRate: 0 });
    await search.fill('Aster');
    await expect(headings).toHaveText(['Aster']);
    await expect(search).toHaveValue('Aster');
    await expect(search).toBeFocused();
    const departed = page.getByRole('heading', { name: 'Zinnia', exact: true, includeHidden: true });
    if (reducedMotion === 'reduce') await expect(departed).toHaveCount(0);
    else {
      await expect(departed).toBeVisible();
      expect(Math.abs((await retained.boundingBox())!.y - initialRow.y)).toBeLessThan(1);
      expect(Math.abs((await works.boundingBox())!.height - initialTable.height)).toBeLessThan(1);
    }
    // Reversing during the exit must not jump a retained work to the abandoned destination.
    await search.fill('');
    await expect(visualHeadings).toHaveText(['Zinnia', 'Aster', 'Birch']);
    expect(Math.abs((await retained.boundingBox())!.y - initialRow.y)).toBeLessThan(1);
    await search.fill('Aster');
    await search.fill('missing');
    await expect(headings).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Aster', exact: true, includeHidden: true })).toHaveCount(0);
    await search.fill('');
    await search.fill('Aster');
    await timeline.send('Animation.setPlaybackRate', { playbackRate: 1 });
    const playback = await works.evaluate(async (element) => {
      const heading = Array.from(element.querySelectorAll('h3')).find((node) => node.textContent === 'Aster');
      if (!heading) throw new Error('The retained work is unavailable');
      const frames: Array<{ height: number; y: number }> = [];
      let frameId = 0;
      const sample = () => {
        frames.push({ height: element.getBoundingClientRect().height, y: heading.getBoundingClientRect().y });
        frameId = requestAnimationFrame(sample);
      };
      sample();
      await Promise.all(element.getAnimations({ subtree: true }).map((animation) => animation.finished.catch(() => undefined)));
      cancelAnimationFrame(frameId);
      frames.push({ height: element.getBoundingClientRect().height, y: heading.getBoundingClientRect().y });
      return frames;
    });
    await expect(departed).toHaveCount(0);
    if (reducedMotion === 'no-preference') {
      const final = playback.at(-1)!;
      const moving = playback.filter((frame) => frame.height < initialTable.height - 1 && frame.height > final.height + 1);
      expect(moving.length).toBeGreaterThan(1);
      for (const frame of moving) {
        const rowProgress = (initialRow.y - frame.y) / (initialRow.y - final.y);
        const tableProgress = (initialTable.height - frame.height) / (initialTable.height - final.height);
        expect(Math.abs(rowProgress - tableProgress)).toBeLessThan(0.08);
      }
    }

    await timeline.send('Animation.setPlaybackRate', { playbackRate: 0 });
    await search.fill('missing');
    await expect(headings).toHaveCount(0);
    await expect(page.getByText('No matching works', { exact: true })).toBeVisible();
    const lastWork = page.getByRole('heading', { name: 'Aster', exact: true, includeHidden: true });
    if (reducedMotion === 'reduce') await expect(lastWork).toHaveCount(0);
    else await expect(lastWork).toBeVisible();
    await search.fill('');
    await expect(headings).toHaveText(['Zinnia', 'Aster', 'Birch']);
    await expect(visualHeadings).toHaveText(['Zinnia', 'Aster', 'Birch']);
    await expect(search).toBeFocused();
    await expect(search).toHaveValue('');
    await timeline.send('Animation.setPlaybackRate', { playbackRate: 1 });

    await page.getByRole('button', { name: /^Filters and sorting/ }).click();
    await page.getByRole('menu').evaluate(async (menu) => {
      await Promise.all(menu.getAnimations().map((animation) => animation.finished));
    });
    const allTypes = page.getByRole('menuitemradio', { name: 'All types', exact: true });
    const allTypesBounds = await allTypes.boundingBox();
    if (!allTypesBounds) throw new Error('The type filter has no visible bounds');
    await timeline.send('Animation.setPlaybackRate', { playbackRate: 0 });
    await page.getByRole('menuitemradio', { name: 'Official DLC', exact: true }).click();
    await expect(page.getByRole('menuitemradio', { name: 'Official DLC', exact: true })).toBeChecked();
    // Raw input keeps the second filter change inside the held exit phase.
    await page.mouse.click(allTypesBounds.x + allTypesBounds.width / 2, allTypesBounds.y + allTypesBounds.height / 2);
    await expect(allTypes).toBeChecked();
    await expect(visualHeadings).toHaveText(['Zinnia', 'Aster', 'Birch']);
    await timeline.send('Animation.setPlaybackRate', { playbackRate: 1 });
    await page.getByRole('menuitem', { name: 'Done', exact: true }).click();
    await expect(headings).toHaveText(['Zinnia', 'Aster', 'Birch']);
    await timeline.detach();
  });

  test(`README keeps writing and saving across mode changes (${reducedMotion})`, async ({ page }) => {
    test.setTimeout(30_000);
    await page.emulateMedia({ reducedMotion });
    const saved: string[] = [];
    await page.route('**/workshop/api/drafts/*/readme', async (route) => {
      const request = route.request().postDataJSON() as { data: { expectedRevision: number; readme: string } };
      saved.push(request.data.readme);
      await route.fulfill({ json: { schemaVersion: 1, data: {
        draftId: '019f7920-0000-7000-8000-000000000001',
        revision: request.data.expectedRevision + 1,
        changed: true,
        payloadBytes: request.data.readme.length,
      } } });
    });
    await page.goto(`${fixture.origin}/?readme`);
    const source = page.getByRole('textbox', { name: 'README Markdown source' });
    await expect(source).toContainText('Keep this text');
    await source.fill('# Updated text\n\nKeep editing responsive.');
    const views = page.getByRole('group', { name: 'README view' });
    await views.getByRole('button', { name: 'Preview', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Updated text' })).toBeVisible();
    await views.getByRole('button', { name: 'Side by side', exact: true }).click();
    await expect(source).toContainText('Keep editing responsive.');
    await expect(page.getByRole('heading', { name: 'Updated text' })).toBeVisible();
    await views.getByRole('button', { name: 'Source', exact: true }).click();
    await views.getByRole('button', { name: 'Preview', exact: true }).click();
    await views.getByRole('button', { name: 'Source', exact: true }).click();
    await expect(source).toContainText('Keep editing responsive.');
    await source.click();
    await page.keyboard.press('ControlOrMeta+End');
    await page.keyboard.type(' Final edit.');
    await expect(source).toBeFocused();
    await expect.poll(() => saved.at(-1), { timeout: 15_000 }).toContain('Final edit.');
  });

  test(`README accepts the latest mode before the first transition settles (${reducedMotion})`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion });
    for (const gap of [0, 10]) {
      await page.goto(`${fixture.origin}/?readme`);
      const editor = page.getByRole('textbox', { name: 'README Markdown source' });
      await expect(editor).toContainText('Keep this text');
      const content = await editor.textContent();
      const views = page.getByRole('group', { name: 'README view' });
      const preview = views.getByRole('button', { name: 'Preview', exact: true });
      const source = views.getByRole('button', { name: 'Source', exact: true });
      const previewBounds = await preview.boundingBox();
      const sourceBounds = await source.boundingBox();
      if (!previewBounds || !sourceBounds) throw new Error('README mode buttons have no visible bounds');
      // Raw input must reach the second button without waiting for the first mode to render.
      await page.mouse.click(previewBounds.x + previewBounds.width / 2, previewBounds.y + previewBounds.height / 2);
      if (gap) await page.waitForTimeout(gap);
      await page.mouse.click(sourceBounds.x + sourceBounds.width / 2, sourceBounds.y + sourceBounds.height / 2);
      await expect(source).toHaveAttribute('aria-pressed', 'true');
      await expect(source).toBeFocused();
      await expect(editor).toHaveText(content!);
      await expect(page.getByRole('heading', { name: 'Motion fixture' })).toHaveCount(0);

      // Dispatched clicks also cover state ordering without pointer hit testing.
      await preview.dispatchEvent('click');
      await source.dispatchEvent('click');
      await expect(source).toHaveAttribute('aria-pressed', 'true');
      await expect(editor).toHaveText(content!);
      await expect(source).toBeFocused();
    }
  });
}

for (const phase of ['exit', 'reflow'] as const) {
  test(`dashboard settles active ${phase} when reduced motion changes`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(fixture.origin);
    const works = page.getByRole('region', { name: 'Works', exact: true });
    const headings = page.getByRole('heading', { level: 3 });
    const visualHeadings = page.getByRole('heading', { level: 3, includeHidden: true });
    const search = page.getByRole('searchbox', { name: 'Search works' });
    const retained = page.getByRole('heading', { name: 'Aster', exact: true });
    await expect(headings).toHaveText(['Zinnia', 'Aster', 'Birch']);
    const settled = new Map<string, { height: number; y?: number }>();
    // Compare interruption geometry with the same filters rendered without motion.
    for (const query of ['Aster', 'missing', '']) {
      await search.fill(query);
      const bounds = await works.boundingBox();
      if (!bounds) throw new Error('The works region has no visible bounds');
      settled.set(query, { height: bounds.height, y: query === 'missing' ? undefined : (await retained.boundingBox())?.y });
    }
    const timeline = await page.context().newCDPSession(page);
    await timeline.send('Animation.enable');
    await timeline.send('Animation.setPlaybackRate', { playbackRate: 0 });

    for (const query of ['Aster', 'missing', '']) {
      await page.emulateMedia({ reducedMotion: 'no-preference' });
      await search.fill(query);
      const expectedNames = query === '' ? ['Zinnia', 'Aster', 'Birch'] : query === 'Aster' ? ['Aster'] : [];
      await expect(headings).toHaveText(expectedNames);
      const moving = await works.evaluate((element, activePhase) => {
        const animations = element.getAnimations({ subtree: true })
          .filter((animation) => !(animation instanceof CSSAnimation || animation instanceof CSSTransition));
        const latestDelay = Math.max(...animations.map((animation) => animation.effect!.getTiming().delay!));
        const latestEnd = Math.max(...animations.map((animation) => Number(animation.effect!.getComputedTiming().endTime)));
        const progress = activePhase === 'exit' && latestDelay > 0 ? latestDelay / 2 : (latestDelay + latestEnd) / 2;
        for (const animation of animations) animation.currentTime = progress;
        return animations.length;
      }, phase);
      expect(moving).toBeGreaterThan(0);
      await page.emulateMedia({ reducedMotion: 'reduce' });
      const remainingAnimations = await works.evaluate(async (element) => {
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
        return element.getAnimations({ subtree: true })
          .filter((animation) => !(animation instanceof CSSAnimation || animation instanceof CSSTransition)).length;
      });
      // The held timeline cannot conceal a missing preference listener by finishing normally.
      expect(remainingAnimations).toBe(0);
      await expect(visualHeadings).toHaveText(expectedNames);
      await expect(search).toBeFocused();
      await expect(search).toHaveValue(query);
      const bounds = await works.boundingBox();
      expect(Math.abs(bounds!.height - settled.get(query)!.height)).toBeLessThan(1);
      if (query !== 'missing') {
        expect(Math.abs((await retained.boundingBox())!.y - settled.get(query)!.y!)).toBeLessThan(1);
      } else {
        await expect(page.getByText('No matching works', { exact: true })).toBeVisible();
      }
    }
    await timeline.send('Animation.setPlaybackRate', { playbackRate: 1 });
    await timeline.detach();
  });
}

test('mobile read-only README keeps source and preview available without View Transitions support', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => { Reflect.set(document, 'startViewTransition', undefined); });
  await page.goto(`${fixture.origin}/?readme&readonly`);
  const source = page.getByRole('textbox', { name: 'README Markdown source' });
  await expect(source).toHaveAttribute('aria-readonly', 'true');
  const views = page.getByRole('group', { name: 'README view' });
  await views.getByRole('button', { name: 'Preview', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Motion fixture' })).toBeVisible();
  await views.getByRole('button', { name: 'Source', exact: true }).click();
  await expect(source).toContainText('Keep this text');
});
