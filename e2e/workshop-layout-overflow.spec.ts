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

