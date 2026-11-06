import { expect, test, type Locator, type Page } from '@playwright/test';
import {
  compileFixtureStyles,
  startStaticReactSpa,
  type StaticReactSpa,
} from '@daoyuan/config/testing/browser-fixture';
import { readTextContrast } from '@daoyuan/config/testing/text-contrast';

let fixture: StaticReactSpa;
test.use({ isMobile: false, hasTouch: false });
test.beforeAll(async () => {
  test.setTimeout(90_000);
  fixture = await startStaticReactSpa({
    directory: new URL('../../browser-fixtures/workshop-layout/', import.meta.url),
    conditions: ['cloudflare', 'style'],
    // Measure against the compiled Tailwind output so preflight and utilities match the app.
    compiledStyles: await compileFixtureStyles(new URL('../../../../src/app/globals.css', import.meta.url)),
  });
});
test.afterAll(async () => { await fixture?.close(); });

const longPublication = 'mod:pub_v1_0c5522ff738afa3499f16d8a1daafe79@1.0.3';

async function open(page: Page, width: number, path: string) {
  await page.setViewportSize({ width, height: 900 });
  await page.goto(`${fixture.origin}${path}`);
}

async function expectNoPageScroll(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
}

async function box(locator: Locator) {
  const rect = await locator.boundingBox();
  expect(rect).not.toBeNull();
  return rect!;
}

/** Fits the element's content box, so neither scrollbar can appear. */
async function expectNoOverflow(locator: Locator) {
  const size = await locator.evaluate((element) => ({
    clientWidth: element.clientWidth,
    scrollWidth: element.scrollWidth,
    clientHeight: element.clientHeight,
    scrollHeight: element.scrollHeight,
  }));
  expect(size.scrollWidth).toBeLessThanOrEqual(size.clientWidth);
  expect(size.scrollHeight).toBeLessThanOrEqual(size.clientHeight);
}

for (const width of [320, 1280]) {
  test(`review entry names take priority over long identifiers at ${width}px`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await open(page, width, '/review-feedback?long-entries&locale=zh');
    const entries = page.getByRole('region', { name: '条目', exact: true });
    await entries.scrollIntoViewIfNeeded();
    await expectNoOverflow(entries.getByText('势力背景', { exact: true }));
    for (const name of ['势力背景', 'ACharacterNameWithoutAnySpaces'.repeat(3)]) {
      const row = entries.getByRole('button').filter({ hasText: name });
      await expectNoOverflow(row);
      const label = row.getByText(name, { exact: true });
      await expect(label).toBeVisible();
      const id = row.getByTitle(/^entry_/);
      for (const text of [label, id]) {
        const lineHeight = await text.evaluate((node) => parseFloat(getComputedStyle(node).lineHeight));
        expect((await box(text)).height).toBeLessThanOrEqual(lineHeight + 1);
      }
      if (width < 640) expect(await id.evaluate((node) => node.scrollWidth > node.clientWidth)).toBe(true);
    }
    await expectNoPageScroll(page);
  });
}

for (const width of [320, 344, 360, 375, 390, 412, 430, 480, 507, 1280]) {
  test(`publication task identifiers stay readable inside their row at ${width}px`, async ({ page }) => {
    await open(page, width, '/publications');
    const tasks = page.getByRole('region', { name: 'Publication tasks', exact: true });
    const list = tasks.getByRole('list');
    const heading = tasks.getByRole('heading', { name: longPublication, exact: true });
    await expect(heading).toHaveAttribute('title', longPublication);
    const row = tasks.getByRole('listitem').filter({ has: page.getByRole('heading', { name: longPublication, exact: true }) });
    const badge = row.getByText('Publishing', { exact: true });

    const listBox = await box(list);
    const headingBox = await box(heading);
    const badgeBox = await box(badge);
    const rowBox = await box(row);
    const lineHeight = await heading.evaluate((element) => parseFloat(getComputedStyle(element).lineHeight));
    expect(headingBox.x + headingBox.width).toBeLessThanOrEqual(listBox.x + listBox.width);
    expect(Math.round(headingBox.height / lineHeight)).toBeLessThanOrEqual(width >= 1024 ? 1 : 2);
    expect(await list.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
    expect(badgeBox.x).toBeGreaterThanOrEqual(rowBox.x);
    expect(badgeBox.x + badgeBox.width).toBeLessThanOrEqual(rowBox.x + rowBox.width);
    if (width >= 1024) expect(Math.abs(badgeBox.y + badgeBox.height / 2 - (headingBox.y + headingBox.height / 2))).toBeLessThanOrEqual(4);
    await expectNoPageScroll(page);
  });
}

for (const width of [320, 360, 390, 412, 1280]) {
  test(`version diffs keep text rows inside both panels without scrollbars at ${width}px`, async ({ page }) => {
    await open(page, width, '/diffs');
    for (const surface of ['Review version diff', 'Release version diff']) {
      const section = page.getByRole('region', { name: surface, exact: true });
      await section.getByRole('tab', { name: /^Text/ }).click();
      const panel = section.getByRole('tabpanel');
      await expect(panel.getByRole('button', { name: 'View help for Text diff', exact: true })).toBeVisible();
      await expectNoOverflow(panel);
      const panelBox = await box(panel);
      for (const row of await panel.getByRole('listitem').all()) {
        const metadata = row.getByText(/Content size/);
        await expectNoOverflow(metadata);
        const metadataBox = await box(metadata);
        expect(metadataBox.width).toBeGreaterThan(0);
        expect(metadataBox.x + metadataBox.width).toBeLessThanOrEqual(panelBox.x + panelBox.width);
      }
    }
    await expectNoPageScroll(page);
  });
}

for (const width of [390, 1280]) {
  for (const [path, title, content] of [
    ['/review-desk', 'Review queue', { role: 'navigation', name: 'Review type filter' }],
    ['/content-management', 'Content management', { role: 'form', name: 'Content filters' }],
  ] as const) {
    test(`${title} content starts one stack gap below the page header at ${width}px`, async ({ page }) => {
      await open(page, width, path);
      const body = await box(page.getByRole(content.role, { name: content.name, exact: true }));
      const heading = page.getByRole('heading', { level: 1, name: title, exact: true });
      // Mobile content management moves its header into the top bar, so content follows the main padding instead.
      const reference = await heading.isVisible()
        ? await heading.locator('xpath=ancestor::header[1]').evaluate((element) => element.getBoundingClientRect().bottom)
        : await page.getByRole('main').evaluate((element) => element.getBoundingClientRect().top + parseFloat(getComputedStyle(element).paddingTop));
      const stackGap = await page.getByRole('main').evaluate((element) => parseFloat(getComputedStyle(element.firstElementChild!).rowGap));
      expect(body.y - reference).toBeLessThanOrEqual(Math.max(stackGap, 0) + 1);
      await expectNoPageScroll(page);
    });
  }
}

for (const width of [320, 390]) {
  test(`review filter options respond across the whole track at ${width}px`, async ({ page }) => {
    await open(page, width, '/review-desk');
    const filters = page.getByRole('navigation', { name: 'Review type filter', exact: true });
    const track = await box(filters);
    const links = ['All', 'Community MOD', 'Official DLC']
      .map((name) => filters.getByRole('link', { name, exact: true }));
    const boxes = await Promise.all(links.map(box));
    const hits = (link: Locator, x: number, y: number) => link.evaluate(
      (element, point) => element.contains(document.elementFromPoint(point.x, point.y)),
      { x, y },
    );
    for (const [index, option] of boxes.entries()) {
      // Just inside the track's border, beyond the option's own pill.
      const centerX = option.x + option.width / 2;
      expect(await hits(links[index]!, centerX, track.y + 1.5)).toBe(true);
      expect(await hits(links[index]!, centerX, track.y + track.height - 1.5)).toBe(true);
      const next = boxes[index + 1];
      if (next) {
        const midpoint = (option.x + option.width + next.x) / 2;
        const centerY = option.y + option.height / 2;
        expect(await hits(links[index]!, midpoint, centerY)
          || await hits(links[index + 1]!, midpoint, centerY)).toBe(true);
      }
    }
    expect(await hits(links[0]!, track.x + 1.5, track.y + track.height / 2)).toBe(true);
    expect(await hits(links[2]!, track.x + track.width - 1.5, track.y + track.height / 2)).toBe(true);
    await expectNoPageScroll(page);

    const community = boxes[1]!;
    await page.mouse.click(community.x + community.width / 2, track.y + 1.5);
    await expect(page).toHaveURL(`${fixture.origin}/workshop/review?packageType=mod`);
  });
}

async function readLedger(page: Page, name: string) {
  return page.getByRole('definition').first().locator('xpath=ancestor::dl[1]').evaluate((ledger) => {
    const cells = [...ledger.children].map((cell) => {
      const rect = cell.getBoundingClientRect();
      const term = cell.querySelector('dt')!;
      const value = cell.querySelector('dd')!;
      return {
        label: term.textContent ?? '',
        top: Math.round(rect.top),
        left: rect.left,
        right: rect.right,
        width: rect.width,
        clipped: term.scrollWidth > term.clientWidth || value.scrollWidth > value.clientWidth,
      };
    });
    const bounds = ledger.getBoundingClientRect();
    return { name: ledger.getAttribute('aria-label'), left: bounds.left, right: bounds.right, cells };
  }).then((ledger) => {
    expect(ledger.name).toBe(name);
    return ledger;
  });
}

for (const card of ['none', 'loaded']) {
  for (const width of [360, 390, 412]) {
    test(`Chinese dependency ledger splits identity and counters 2 + 4 at ${width}px (${card} card)`, async ({ page }) => {
      await open(page, width, `/ledger?locale=zh&card=${card}`);
      const ledger = await readLedger(page, '本地预览统计');
      const rows = [...new Set(ledger.cells.map((cell) => cell.top))].map((top) => ledger.cells.filter((cell) => cell.top === top).map((cell) => cell.label));
      expect(rows).toEqual([['角色卡', '核心'], ['已安装', '调整', '锁定', '移除']]);
      const [identityCells, counterCells] = [ledger.cells.slice(0, 2), ledger.cells.slice(2)];
      const widestCounter = Math.max(...counterCells.map((cell) => cell.width));
      for (const cell of identityCells) expect(cell.width).toBeGreaterThanOrEqual(2 * widestCounter);
      for (const cell of ledger.cells) {
        expect(cell.left, cell.label).toBeGreaterThanOrEqual(ledger.left - 0.5);
        expect(cell.right, cell.label).toBeLessThanOrEqual(ledger.right + 0.5);
        expect(cell.clipped, cell.label).toBe(false);
      }
      await expectNoPageScroll(page);
    });
  }
}

for (const { width, truncated } of [{ width: 360, truncated: 3 }, { width: 390, truncated: 3 }, { width: 412, truncated: 2 }]) {
  test(`English dependency ledger keeps three equal columns at ${width}px`, async ({ page }) => {
    await open(page, width, '/ledger?locale=en&card=none');
    const ledger = await readLedger(page, 'Local preview statistics');
    expect(new Set(ledger.cells.map((cell) => cell.top)).size).toBe(2);
    expect(new Set(ledger.cells.map((cell) => Math.round(cell.width))).size).toBe(1);
    expect(ledger.cells.filter((cell) => cell.clipped).length).toBeLessThanOrEqual(truncated);
    await expectNoPageScroll(page);
  });
}

test('review portraits stay closely spaced and scroll', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await open(page, 1280, '/review-submission?large-gallery');
  const assets = page.getByRole('region', { name: 'Image asset', exact: true });
  const first = assets.getByRole('button', { name: 'Snow 1', exact: true });
  const second = assets.getByRole('button', { name: 'Snow 2', exact: true });
  await expect(first).toBeVisible();
  await expect(second).toBeVisible();

  await expect.poll(async () => {
    const firstBox = await box(first);
    const secondBox = await box(second);
    return (secondBox.x - firstBox.x - firstBox.width) / firstBox.width;
  }).toBeLessThan(0.3);
  const firstBox = await box(first);
  const secondBox = await box(second);
  expect(secondBox.x).toBeGreaterThan(firstBox.x + firstBox.width);

  await assets.getByRole('button', { name: 'Scroll images forward', exact: true }).click();
  await expect(first).not.toBeInViewport();
});

test('review submission keeps badges readable and summary cards in the desktop aside', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await open(page, 1280, '/review-submission');
  const badges = ['Community MOD', 'v5.2.2', 'Awaiting review']
    .map((name) => page.getByText(name, { exact: true }));
  for (const badge of badges) {
    await expect(badge).toBeVisible();
    await expectNoOverflow(badge);
  }
  const badgeBoxes = await Promise.all(badges.map(box));
  const badgeHeights = badgeBoxes.map((bounds) => bounds.height);
  expect(Math.max(...badgeHeights) - Math.min(...badgeHeights)).toBeLessThanOrEqual(0.5);
  const badgeCenters = badgeBoxes.map((bounds) => bounds.y + bounds.height / 2);
  expect(Math.max(...badgeCenters) - Math.min(...badgeCenters)).toBeLessThanOrEqual(0.5);
  const validationBadge = page.getByRole('region', { name: 'Validation report', exact: true })
    .getByText('Passed', { exact: true });
  const compactBadgeBox = await box(validationBadge);
  expect(compactBadgeBox.height).toBeGreaterThan(0);
  expect(compactBadgeBox.height).toBeLessThan(badgeHeights[0]!);

  const packageLabel = await box(page.getByText('Package identifier:', { exact: true }));
  const submissionLabel = await box(page.getByText('Submission ID:', { exact: true }));
  expect(packageLabel.x).toBe(submissionLabel.x);
  const packageValue = await box(page.getByText('mod:pub_v1_b81c3e2c3f57ad43e9c954cb711d82ba.z', { exact: true }));
  const submissionValue = await box(page.getByTitle('01890d57-02d8-7cc1-98a1-123456789a01', { exact: true }));
  expect(packageValue.x).toBe(submissionValue.x);
  expect(submissionValue.y).toBeGreaterThanOrEqual(packageValue.y + packageValue.height);
  const metadata = await box(page.getByText('Owner: Official DaoYuan', { exact: true }));
  expect(metadata.y).toBeGreaterThanOrEqual(submissionValue.y + submissionValue.height);

  const content = page.getByRole('region', { name: 'Image asset', exact: true });
  const aside = page.getByRole('complementary');
  for (const title of ['Validation report', 'Change summary']) {
    await expect(aside.getByRole('region', { name: title, exact: true })).toBeVisible();
    await expect(page.getByRole('region', { name: title, exact: true })).toHaveCount(1);
  }
  for (const title of ['Image asset', 'Release description (README)']) {
    await expect(page.getByRole('region', { name: title, exact: true })).toBeVisible();
    await expect(aside.getByRole('region', { name: title, exact: true })).toHaveCount(0);
  }
  await expect(aside.getByRole('region', { name: 'Publication status', exact: true })).toHaveCount(0);
  const validationStats = aside.getByRole('region', { name: 'Validation report', exact: true })
    .getByRole('definition');
  const statBoxes = await Promise.all((await validationStats.all()).map(box));
  const countBox = statBoxes[0]!;
  const informationBox = statBoxes[2]!;
  const rulesetBox = statBoxes[3]!;
  expect(Math.abs(informationBox.y - countBox.y)).toBeLessThanOrEqual(0.5);
  expect(rulesetBox.y).toBeGreaterThan(countBox.y + countBox.height);
  expect(rulesetBox.width).toBeGreaterThan(2 * countBox.width);
  await expectNoOverflow(validationStats.filter({ hasText: '2026-09-07.v1' }));
  const contentBox = await box(content);
  const asideBox = await box(aside);
  expect(asideBox.x).toBeGreaterThanOrEqual(contentBox.x + contentBox.width);
  await expectNoPageScroll(page);

  await page.getByRole('region', { name: 'Release description (README)', exact: true })
    .scrollIntoViewIfNeeded();
  const trigger = page.getByRole('button', { name: 'Review workspace', exact: true });
  const triggerBox = await box(trigger);
  expect(Math.abs(triggerBox.x + triggerBox.width - asideBox.x - asideBox.width)).toBeLessThanOrEqual(1);
  await trigger.click();
  const drawer = page.getByRole('dialog', { name: 'Review workspace', exact: true });
  await expect(drawer).toBeVisible();
  await expect(drawer.getByRole('region', { name: 'Review decision', exact: true })).toBeVisible();
  await expect(drawer.getByRole('region', { name: 'Dependencies and conflicts', exact: true })).toBeVisible();
  await expect(drawer.getByRole('region', { name: 'Dependency check details', exact: true })).toBeVisible();
  await expect(drawer.getByRole('region', { name: 'Publication status', exact: true })).toHaveCount(0);

  await expect(drawer.getByRole('tabpanel')).toHaveCount(1);
  await expect(drawer.getByRole('tabpanel', { name: 'Approve and publish', exact: true })).toBeVisible();
  await drawer.getByRole('tab', { name: 'Reject and request revisions', exact: true }).click();
  await expect(drawer.getByRole('tabpanel', { name: 'Reject and request revisions', exact: true })).toBeVisible();
  await expect(drawer.getByRole('tabpanel', { name: 'Approve and publish', exact: true })).toHaveCount(0);
  const reason = drawer.getByRole('textbox', { name: 'Overall rejection reason', exact: true });
  await reason.fill('Preserve this review draft');
  await drawer.getByRole('button', { name: 'Close review workspace', exact: true }).click();
  await expect(drawer).toHaveCount(0);
  await trigger.click();
  await expect(reason).toHaveValue('Preserve this review draft');

  await drawer.getByRole('tab', { name: 'Approve and publish', exact: true }).click();
  await drawer.getByRole('button', { name: 'Approve and publish', exact: true }).click();
  const confirmation = page.getByRole('dialog', { name: 'Approve and start publication?', exact: true });
  await expect(confirmation).toBeVisible();
  await expectNoOverflow(confirmation);
  await expectNoOverflow(confirmation.getByText(/Target: Snow/));
  for (const action of ['Cancel', 'Confirm approval and publication']) {
    await expect(confirmation.getByRole('button', { name: action, exact: true })).toBeInViewport({ ratio: 1 });
  }
  await confirmation.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(confirmation).toHaveCount(0);
  await drawer.getByRole('tab', { name: 'Reject and request revisions', exact: true }).click();
  await expect(reason).toHaveValue('Preserve this review draft');
});

test('approved review keeps exactly three ordered cards in the aside', async ({ page }) => {
  await open(page, 1280, '/review-submission?state=approved');
  const aside = page.getByRole('complementary');
  await expect(aside.getByRole('region')).toHaveCount(3);
  await expect(aside.getByRole('heading', { level: 2 })).toHaveText([
    'Validation report',
    'Change summary',
    'Publication status',
  ]);
  await expect(aside.getByRole('region', { name: 'Publication status', exact: true })).toBeVisible();
  await expect(aside.getByRole('link', { name: 'View publication record', exact: true })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Publication status', exact: true })).toHaveCount(1);
  await expectNoPageScroll(page);
});

test('review failure diagnostics stay open without moving the close button', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.route('**/workshop/api/review/submissions/*/decisions', (route) => route.fulfill({
    status: 503,
    json: { schemaVersion: 1, data: { code: 'SERVICE_UNAVAILABLE', message: 'Unavailable' } },
  }));
  await open(page, 1280, '/review-submission');
  await page.getByRole('button', { name: 'Review workspace', exact: true }).click();
  const drawer = page.getByRole('dialog', { name: 'Review workspace', exact: true });
  await drawer.getByRole('button', { name: 'Approve and publish', exact: true }).click();
  const confirmation = page.getByRole('dialog', { name: 'Approve and start publication?', exact: true });
  await confirmation.getByRole('button', { name: 'Confirm approval and publication', exact: true }).click();
  const diagnostics = drawer.getByText('Diagnostics', { exact: true });
  await expect(diagnostics).toBeVisible();
  const close = drawer.getByRole('button', { name: 'Close review workspace', exact: true });
  const before = await box(close);
  await diagnostics.click();
  await expect(drawer.getByRole('button', { name: 'Copy diagnostics' })).toBeVisible();
  const after = await box(close);
  expect(Math.abs(after.x - before.x)).toBeLessThan(1);
  expect(Math.abs(after.y - before.y)).toBeLessThan(1);
});

test('review analysis keeps balanced columns and aligned chrome while resizing', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await open(page, 1220, '/review-submission?scripts');
  await page.getByRole('button', { name: 'Review workspace', exact: true }).click();
  const drawer = page.getByRole('dialog', { name: 'Review workspace', exact: true });
  const risk = drawer.getByRole('region', { name: 'Risk classification', exact: true });
  const comments = drawer.getByRole('region', { name: /^Code review comments/ });

  // Exercise the minimum, fluid and maximum side-column widths, then shrink again.
  for (const width of [1220, 1440, 1920, 1220]) {
    await test.step(`${width}px`, async () => {
      await page.setViewportSize({ width, height: 900 });
      await expect(async () => {
        const [left, middle, right, heading, close, sectionHeading] = await Promise.all([
          box(risk), box(comments), box(drawer),
          box(drawer.getByRole('heading', { name: 'Review workspace', exact: true })),
          box(drawer.getByRole('button', { name: 'Close review workspace', exact: true })),
          box(drawer.getByRole('heading', { name: 'Dependencies and conflicts', exact: true })),
        ]);
        const firstGap = middle.x - left.x - left.width;
        const secondGap = right.x - middle.x - middle.width;
        expect(Math.abs(firstGap - secondGap)).toBeLessThanOrEqual(2);
        expect(Math.abs(left.width - right.width)).toBeLessThanOrEqual(2);
        expect(middle.width).toBeGreaterThan(left.width);
        expect(Math.abs(left.y - middle.y)).toBeLessThanOrEqual(2);
        expect(Math.abs(middle.y - right.y)).toBeLessThanOrEqual(2);
        expect(Math.abs(left.x - (width - right.x - right.width))).toBeLessThanOrEqual(2);
        expect(Math.abs(heading.x - sectionHeading.x)).toBeLessThanOrEqual(1);
        expect(Math.abs(heading.y + heading.height / 2 - close.y - close.height / 2)).toBeLessThanOrEqual(1);
        await expectNoPageScroll(page);
      }).toPass({ timeout: 10_000 });
    });
  }
});

for (const theme of ['default', 'dark', 'light']) {
  test(`review code retains readable syntax colors in the ${theme} theme`, async ({ page }) => {
    await open(page, 1440, '/review-submission?scripts');
    await page.evaluate((value) => {
      if (value !== 'default') document.documentElement.dataset.theme = value;
    }, theme);
    await page.getByRole('button', { name: 'Review workspace', exact: true }).click();
    const token = page.getByRole('region', { name: /^Round badge .* · Original source$/ })
      .getByRole('group', { name: 'Code snippet', exact: true }).getByText('eval', { exact: true });
    await expect(token).toBeVisible();
    const contrast = await readTextContrast(token);
    expect(contrast.ratio, `${contrast.color} on ${contrast.backgroundColor}`).toBeGreaterThanOrEqual(4.5);
  });
}

for (const width of [320, 390, 1024]) {
  test(`review script source stays focusable and contained at ${width}px`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await open(page, width, '/review-submission?scripts');
    await page.getByRole('button', { name: 'Review workspace', exact: true }).click();
    const drawer = page.getByRole('dialog', { name: 'Review workspace', exact: true });
    const snippet = drawer.getByRole('region', { name: /^Round badge .* · Original source$/ })
      .getByRole('group', { name: 'Code snippet', exact: true });
    await snippet.scrollIntoViewIfNeeded();
    await expect(snippet).toBeInViewport({ ratio: 0.25 });
    await snippet.focus();
    await page.keyboard.press('ArrowRight');
    await expect(snippet).toBeFocused();
    if (width < 1024) {
      await expect.poll(() => snippet.evaluate((element) => element.scrollLeft)).toBeGreaterThan(0);
    }
    const bounds = await box(snippet);
    expect(bounds.x).toBeGreaterThanOrEqual(0);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(width);
    await expectNoPageScroll(page);
    await drawer.getByRole('button', { name: 'Close review workspace', exact: true }).click();
    await expect(drawer).toHaveCount(0);
  });
}

for (const viewport of [{ width: 390, height: 844 }, { width: 1024, height: 640 }]) {
  for (const surface of ['risk', 'checks', 'comment'] as const) {
    test(`review wheel scrolls through ${surface} content at ${viewport.width}px`, async ({ page }) => {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.setViewportSize(viewport);
      await page.goto(`${fixture.origin}/review-submission?scripts`);
      await page.getByRole('button', { name: 'Review workspace', exact: true }).click();
      const drawer = page.getByRole('dialog', { name: 'Review workspace', exact: true });
      const target = surface === 'risk'
        ? drawer.getByRole('region', { name: 'Risk classification', exact: true }).getByRole('rowheader').first()
        : surface === 'checks'
          ? drawer.getByRole('region', { name: 'Checks', exact: true }).getByText('Precheck', { exact: true })
          : drawer.getByRole('article', { name: 'Dynamic code evaluation', exact: true });
      await target.hover();
      await expect(target).toBeInViewport({ ratio: 0.5 });
      const before = await box(target);
      const pageScroll = await page.evaluate(() => scrollY);
      await page.mouse.wheel(0, 240);
      await expect.poll(async () => (await box(target)).y).toBeLessThan(before.y);
      const after = await box(target);
      await page.mouse.wheel(0, -240);
      await expect.poll(async () => (await box(target)).y).toBeGreaterThan(after.y);
      expect(await page.evaluate(() => scrollY)).toBe(pageScroll);
      await expect(drawer).toBeVisible();
    });
  }
}

for (const locale of ['en', 'zh']) {
  test(`wide review keeps side cards complete while comments scroll in ${locale}`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await open(page, 1220, `/review-submission?scripts&long-comments&locale=${locale}`);
    await page.getByRole('button', { name: locale === 'en' ? 'Review workspace' : '审核工作台', exact: true }).click();
    const drawer = page.getByRole('dialog');
    const risk = drawer.getByRole('region', { name: locale === 'en' ? 'Risk classification' : '风险分类', exact: true });
    const checks = drawer.getByRole('region', { name: locale === 'en' ? 'Checks' : '检查', exact: true });
    for (const viewport of [{ width: 1220, height: 640 }, { width: 1440, height: 900 }, { width: 1440, height: 640 }]) {
      await page.setViewportSize(viewport);
      for (const section of [risk, checks]) {
        await expect(section).toBeInViewport({ ratio: 1 });
        await expectNoOverflow(section);
      }
      await expectNoOverflow(risk.getByRole('group'));
      await expectNoOverflow(checks.getByRole('list').first());
      for (const row of await risk.getByRole('row').all()) await expect(row).toBeInViewport({ ratio: 1 });
      await expect(checks.getByText(locale === 'en' ? 'Saved' : '已保存', { exact: true })).toBeInViewport({ ratio: 1 });
    }
    await test.step('wheel scrolling stays in the comments column', async () => {
      const target = drawer.getByRole('article', { name: 'Dynamic code evaluation', exact: true });
      await target.hover();
      const before = await box(target);
      const sideCardsBefore = await Promise.all([box(risk), box(checks)]);
      const pageScroll = await page.evaluate(() => scrollY);
      await page.mouse.wheel(0, 240);
      await expect.poll(async () => (await box(target)).y).toBeLessThan(before.y);
      for (const [index, card] of [risk, checks].entries()) {
        expect((await box(card)).y).toBeCloseTo(sideCardsBefore[index]!.y, 1);
      }
      expect(await page.evaluate(() => scrollY)).toBe(pageScroll);
    });
    await test.step('expanded analysis details stay inside the comments column', async () => {
      const sideCardsBefore = await Promise.all([box(risk), box(checks)]);
      const comments = drawer.getByRole('region', { name: locale === 'en' ? /^Code review comments/ : /^代码审查评论/ });
      await drawer.getByText(locale === 'en' ? 'Analysis details' : '分析详情', { exact: true }).click();
      const diagnostics = comments.getByRole('button', {
        name: locale === 'en' ? 'Copy analysis diagnostics' : '复制分析诊断信息', exact: true,
      });
      await diagnostics.scrollIntoViewIfNeeded();
      await expect(diagnostics).toBeInViewport({ ratio: 1 });
      await risk.getByRole('heading').hover();
      await page.mouse.wheel(0, 480);
      await diagnostics.hover();
      const before = await box(diagnostics);
      await page.mouse.wheel(0, -240);
      await expect.poll(async () => (await box(diagnostics)).y).toBeGreaterThan(before.y);
      for (const [index, card] of [risk, checks].entries()) {
        expect((await box(card)).y).toBeCloseTo(sideCardsBefore[index]!.y, 1);
      }
    });
  });
}

test('stacked analysis uses section dividers and keeps only code blocks framed while resizing', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await open(page, 390, '/review-submission?scripts');
  await page.getByRole('button', { name: 'Review workspace', exact: true }).click();
  const drawer = page.getByRole('dialog', { name: 'Review workspace', exact: true });
  const sections = [
    drawer.getByRole('region', { name: 'Risk classification', exact: true }),
    drawer.getByRole('region', { name: 'Checks', exact: true }),
    drawer.getByRole('region', { name: /^Code review comments/ }),
  ];
  const analysis = drawer.locator('.c-review-workspace__analysis');
  const code = drawer.getByRole('region', { name: /^Round badge .* · Original source$/ });
  const surface = (element: Element) => {
    const style = getComputedStyle(element);
    return {
      border: [style.borderRightWidth, style.borderBottomWidth, style.borderLeftWidth]
        .some((width) => parseFloat(width) > 0),
      separator: parseFloat(style.borderTopWidth) > 0
        && style.borderTopStyle === 'solid' && style.borderTopColor !== 'rgba(0, 0, 0, 0)',
      shadow: style.boxShadow !== 'none',
      background: style.backgroundColor !== 'rgba(0, 0, 0, 0)',
    };
  };
  for (const width of [320, 390, 1024, 1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    const columns = width === 1440;
    for (const [index, section] of sections.entries()) {
      await expect.poll(() => section.evaluate(surface)).toEqual({
        border: columns, separator: columns || index > 0, shadow: columns, background: columns,
      });
    }
    await expect.poll(async () => (await analysis.evaluate(surface)).separator).toBe(width < 1024);
    expect((await code.locator('[data-slot="code-block"]').evaluate(surface)).border).toBe(true);
    if (!columns) {
      const [sectionBounds, codeBounds] = await Promise.all([box(sections[2]!), box(code)]);
      expect(Math.abs(sectionBounds.x - codeBounds.x)).toBeLessThanOrEqual(1);
      expect(Math.abs(sectionBounds.width - codeBounds.width)).toBeLessThanOrEqual(1);
    }
    await expectNoPageScroll(page);
  }
});

for (const width of [390, 1440]) {
  test(`review source gaps expand and collapse with the keyboard at ${width}px`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await open(page, width, '/review-submission?scripts');
    await page.getByRole('button', { name: 'Review workspace', exact: true }).click();
    const drawer = page.getByRole('dialog', { name: 'Review workspace', exact: true });
    const sync = drawer.getByRole('region', { name: /^Chat sync .* · Original source$/ });
    const expand = sync.getByRole('button', { name: 'Show 2 hidden lines', exact: true });
    await expand.focus();
    await page.keyboard.press('Enter');
    const collapse = sync.getByRole('button', { name: 'Hide 2 lines', exact: true });
    await expect(collapse).toHaveAttribute('aria-expanded', 'true');
    await expect(sync.getByRole('group', { name: 'Code snippet', exact: true }))
      .toContainText('// Keeps a copy of the chat.');
    await collapse.focus();
    await page.keyboard.press('Space');
    await expect(expand).toHaveAttribute('aria-expanded', 'false');
    await expect(expand).toBeFocused();
    await expect(sync.getByRole('group', { name: 'Code snippet', exact: true }))
      .not.toContainText('// Keeps a copy of the chat.');
    const badge = drawer.getByRole('region', { name: /^Round badge .* · Original source$/ });
    await expect(badge.getByRole('group', { name: 'Code snippet', exact: true })).toContainText('});');
    await expect(badge.getByRole('button', { name: /^Show 1 / })).toHaveCount(0);
    const derived = drawer.getByRole('region', { name: /^Round badge .* · Derived view/ });
    await expect(derived).toContainText('Only the cited excerpt is available');
    await expect(derived.getByRole('button', { name: /^(Show|Hide) \d+ /u })).toHaveCount(0);
  });
}

for (const width of [320, 390]) {
  test(`review workspace and content stay within a ${width}px mobile viewport`, async ({ page }) => {
    await open(page, width, '/review-submission?shell');
    await expectNoPageScroll(page);
    const aside = page.getByRole('complementary');
    await expectNoOverflow(aside);
    for (const card of await aside.getByRole('region').all()) {
      await expectNoOverflow(card);
    }
    const trigger = page.getByRole('button', { name: 'Review workspace', exact: true });
    const triggerBox = await box(trigger);
    const wikiBox = await box(page.getByRole('link', { name: 'WIKI', exact: true }));
    expect(Math.abs(triggerBox.x + triggerBox.width - wikiBox.x - wikiBox.width)).toBeLessThanOrEqual(1);
    expect(triggerBox.y + triggerBox.height).toBeLessThan(wikiBox.y);
    await trigger.click();
    const drawer = page.getByRole('dialog', { name: 'Review workspace', exact: true });
    await expect(drawer).toBeVisible();
    await expect.poll(async () => (await box(drawer)).x).toBeGreaterThanOrEqual(0);
    await expect.poll(async () => {
      const bounds = await box(drawer);
      return bounds.x + bounds.width;
    }).toBeLessThanOrEqual(width);
    await expectNoPageScroll(page);
    // At this width the rejection label wraps while approval stays on one line.
    if (width === 390) {
      const [approve, reject] = await Promise.all([
        box(drawer.getByRole('tab', { name: 'Approve and publish', exact: true })),
        box(drawer.getByRole('tab', { name: 'Reject and request revisions', exact: true })),
      ]);
      expect(Math.abs(approve.height - reject.height)).toBeLessThanOrEqual(0.5);
    }
    await drawer.getByRole('button', { name: 'Approve and publish', exact: true }).click();
    const confirmation = page.getByRole('dialog', { name: 'Approve and start publication?', exact: true });
    await expectNoOverflow(confirmation);
    await expectNoOverflow(confirmation.getByText(/Target: Snow/));
    for (const action of ['Cancel', 'Confirm approval and publication']) {
      await expect(confirmation.getByRole('button', { name: action, exact: true })).toBeInViewport({ ratio: 1 });
    }
    await confirmation.getByRole('button', { name: 'Cancel', exact: true }).click();
    await drawer.getByRole('tab', { name: 'Reject and request revisions', exact: true }).click();
    await expect(drawer.getByRole('tabpanel')).toHaveCount(1);
    await drawer.getByRole('textbox', { name: 'Overall rejection reason', exact: true })
      .fill('Mobile review draft');
    await drawer.getByRole('button', { name: 'Close review workspace', exact: true }).click();
    await expect(drawer).toHaveCount(0);
    await trigger.click();
    await expect(drawer.getByRole('textbox', { name: 'Overall rejection reason', exact: true }))
      .toHaveValue('Mobile review draft');
  });
}

for (const width of [390, 1280]) {
  test(`rejected review feedback returns to interactive content at ${width}px`, async ({ page }) => {
    await page.route('**/workshop/api/review/submissions/**/assets/**/preview', (route) => route.fulfill({
      contentType: 'image/svg+xml',
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="480" height="720"><rect width="480" height="720" fill="slateblue"/></svg>',
    }));
    await open(page, width, '/review-feedback');
    const trigger = page.getByRole('button', { name: 'Review workspace', exact: true });
    const drawer = page.getByRole('dialog', { name: 'Review workspace', exact: true });

    for (const { linkName, targetId, focusRole } of [
      { linkName: /^Location.*Entry/, targetId: 'review-entry-entry_01890d57-02d8-7cc1-98a1-123456789a11', focusRole: 'button' },
      { linkName: /^Related.*Asset/, targetId: 'review-asset-asset_01890d57-02d8-7cc1-98a1-123456789a12', focusRole: null },
      { linkName: /^Related.*Style file/, targetId: 'review-file-assets/theme.css', focusRole: 'button' },
      { linkName: /^Related.*README/, targetId: 'review-file-README.md', focusRole: 'link' },
    ] as const) {
      await trigger.click();
      await drawer.getByRole('link', { name: linkName }).click();
      await expect(drawer).toHaveCount(0);
      await expect(page).toHaveURL((url) => url.hash === `#${targetId}`);
      const target = page.locator(`[id="${targetId}"]`);
      const focusTarget = focusRole ? target.getByRole(focusRole) : target;
      await expect(focusTarget).toBeFocused();
      await expect(target).toBeInViewport();
    }

    await trigger.click();
    await drawer.getByRole('link', { name: /^Related.*dlc:daoyuan.core/ }).click();
    await expect(drawer).toBeVisible();
    await expect(drawer.getByText('dlc:daoyuan.core', { exact: true })).toBeInViewport();
    await page.keyboard.press('Escape');
    await expect(drawer).toHaveCount(0);
    await expect(trigger).toBeFocused();
  });
}
