import { expect, test, type Locator, type Page } from '@playwright/test';
import {
  compileWorkshopStyles,
  startStaticReactSpa,
  type StaticReactSpa,
} from '../apps/workshop/tooling/browser-fixtures/navigation/static-react-spa';

let fixture: StaticReactSpa;
test.use({ isMobile: false, hasTouch: false });
test.beforeAll(async () => {
  test.setTimeout(90_000);
  fixture = await startStaticReactSpa({
    directory: new URL('../apps/workshop/tooling/browser-fixtures/workshop-layout/', import.meta.url),
    conditions: ['cloudflare', 'style'],
    // Measure against the compiled Tailwind output so preflight and utilities match the app.
    compiledStyles: await compileWorkshopStyles(new URL('../apps/workshop/src/app/globals.css', import.meta.url)),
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
    ['/review-desk', 'Review queue', { role: 'navigation', name: 'Review filters' }],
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
