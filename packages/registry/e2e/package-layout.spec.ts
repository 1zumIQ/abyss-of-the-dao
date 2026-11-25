import { expect, test } from '@playwright/test';
import { compileFixtureStyles, startStaticReactSpa, type StaticReactSpa } from '@daoyuan/config/testing/browser-fixture';
import { translate } from '@daoyuan/i18n/core';
import { registryMessages } from '@daoyuan/registry/messages';

let fixture: StaticReactSpa;
test.beforeAll(async () => {
  fixture = await startStaticReactSpa({
    directory: new URL('./fixtures/package-layout/', import.meta.url),
    conditions: ['cloudflare', 'style'],
    compiledStyles: await compileFixtureStyles(new URL('./styles.css', import.meta.url)),
  });
});
test.afterAll(async () => { await fixture?.close(); });

test('mobile worldbook preview gives the title and status badges their own rows', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(fixture.origin);
  const name = '铸魂之材 · 工匠遗留的一箱手制器具';
  await page.getByRole('button', { name }).click();
  const dialog = page.getByRole('dialog', { name });
  const title = dialog.getByRole('heading', { name });
  await expect(title).toBeVisible();
  const enabled = (await dialog.getByText(translate(registryMessages, 'zh', 'enable'), { exact: true }).boundingBox())!;
  const selective = (await dialog.getByText(translate(registryMessages, 'zh', 'selective'), { exact: true }).boundingBox())!;
  const titleBounds = (await title.boundingBox())!;
  const clippedTitle = await title.evaluate((heading) =>
    Math.max(heading.scrollWidth - heading.clientWidth, heading.scrollHeight - heading.clientHeight),
  );
  expect(clippedTitle, 'full title is readable').toBeLessThanOrEqual(1);
  expect(enabled.y).toBeGreaterThanOrEqual(titleBounds.y + titleBounds.height);
  expect(selective.y).toBeLessThan(enabled.y + enabled.height);
});

test('tablet package panel contains its artwork when text makes the panel taller', async ({ page }) => {
  await page.setViewportSize({ width: 820, height: 1100 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`${fixture.origin}/?long`);
  const hero = page.getByRole('banner');
  await expect(hero).toBeVisible();
  expect(await hero.evaluate((element) => element.scrollHeight - element.clientHeight)).toBeLessThanOrEqual(1);
});

test('mobile installation status sits beside the install button', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(fixture.origin);
  const hero = page.getByRole('banner');
  const install = hero.getByRole('button', { name: '安装', exact: true });
  const status = hero.getByRole('status');
  await expect(status).toBeVisible();
  const buttonBounds = (await install.boundingBox())!;
  const statusBounds = (await status.boundingBox())!;
  expect(statusBounds.x).toBeGreaterThanOrEqual(buttonBounds.x + buttonBounds.width);
  expect(statusBounds.y + statusBounds.height / 2).toBeGreaterThanOrEqual(buttonBounds.y);
  expect(statusBounds.y + statusBounds.height / 2).toBeLessThanOrEqual(buttonBounds.y + buttonBounds.height);
});
