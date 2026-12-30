import { expect, test, type Route } from '@playwright/test';
import { compileFixtureStyles, startStaticReactSpa, type StaticReactSpa } from '@daoyuan/config/testing/browser-fixture';
import {
  bounds,
  expectAbove,
  expectContained,
  expectNoOverflow,
  expectNoPageOverflow,
  expectSameBounds,
} from '@daoyuan/config/testing/browser-geometry';
import { translate } from '@daoyuan/i18n/core';
import { registryMessages } from '@daoyuan/registry/messages';
import { entryFieldLabel } from '@daoyuan/release-presentation/domain/entry-fields';
import { workshopModalAssetCodecV4 } from '@daoyuan/domain/modal-asset';
import { releaseBrowseCodec, releaseBrowseUrl } from '@daoyuan/registry/domain/release-browse';
import { createWorkshopModalTestDocument, workshopModalTestIds } from '../testing/modal-asset-fixture';
import { coreDependencies, coverUrl, fixtureInstallLabel, summaries, textAfterImage, historyIdentity, displayName, entryId, galleryUrl } from './fixtures/package-layout/values';

let fixture: StaticReactSpa;
test.beforeAll(async () => {
  fixture = await startStaticReactSpa({
    directory: new URL('./fixtures/package-layout/', import.meta.url),
    conditions: ['cloudflare', 'style'],
    compiledStyles: await compileFixtureStyles(new URL('./styles.css', import.meta.url)),
  });
});
test.afterAll(async () => { await fixture?.close(); });
test.beforeEach(async ({ page }) => {
  await page.route(galleryUrl, (route) => route.fulfill({
    contentType: 'image/webp', body: Buffer.from(coverUrl.split(',')[1]!, 'base64'),
  }));
});

async function openHistory(page: import('@playwright/test').Page, withImage = false) {
  const document = createWorkshopModalTestDocument();
  if (withImage) document.worldbook.content += `\n\n![附图](${workshopModalTestIds.imageUrl})\n\n${textAfterImage}`;
  const asset = workshopModalAssetCodecV4.encode({
    type: 'workshop', packageId: historyIdentity.packageId, version: historyIdentity.version, entryId, entryType: 'worldbook',
    document: { ...document, displayName, images: [] },
    textImages: [{ url: workshopModalTestIds.imageUrl, width: 150, height: 200 }],
  });
  const url = releaseBrowseUrl(historyIdentity, { kind: 'entry-detail', entryId });
  await page.route(fixture.origin + url, (route) => route.fulfill({ json: releaseBrowseCodec.encode({
    ...historyIdentity, view: { kind: 'entry-detail', projection: { presentation: 'modal', asset: asset.data } },
  }) }));
  await page.goto(`${fixture.origin}/?historical`);
  await page.getByRole('button', { name: displayName }).click();
  return page.getByRole('dialog', { name: displayName });
}

test('mobile worldbook preview gives the title and status badges their own rows', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const dialog = await openHistory(page);
  const title = dialog.getByRole('heading', { name: displayName });
  await expect(title).toBeVisible();
  const enabled = (await dialog.getByText(translate(registryMessages, 'zh', 'enable'), { exact: true }).boundingBox())!;
  const selective = (await dialog.getByText(entryFieldLabel('/worldbook/selective', 'zh'), { exact: true }).boundingBox())!;
  const titleBounds = (await title.boundingBox())!;
  const clippedTitle = await title.evaluate((heading) =>
    Math.max(heading.scrollWidth - heading.clientWidth, heading.scrollHeight - heading.clientHeight),
  );
  expect(clippedTitle, 'full title is readable').toBeLessThanOrEqual(1);
  expect(enabled.y).toBeGreaterThanOrEqual(titleBounds.y + titleBounds.height);
  expect(selective.y).toBeLessThan(enabled.y + enabled.height);
});

for (const width of [390, 1280]) {
  test(`worldbook preview reserves body image space before decoding at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    let hold!: (route: Route) => void;
    const request = new Promise<Route>((resolve) => { hold = resolve; });
    await page.route(workshopModalTestIds.imageUrl, hold);
    const dialog = await openHistory(page, true);
    const image = dialog.getByRole('img', { name: '附图' });
    const following = dialog.getByText(textAfterImage);
    const route = await request;
    const before = await bounds(dialog);
    const belowImage = await bounds(following);

    await route.fulfill({ contentType: 'image/webp', body: Buffer.from(coverUrl.split(',')[1]!, 'base64') });
    await image.evaluate((element: HTMLImageElement) => element.decode());

    await expectSameBounds(dialog, before);
    await expectSameBounds(following, belowImage);
  });
}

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
  const install = hero.getByRole('button', { name: fixtureInstallLabel.zh, exact: true });
  const status = hero.getByRole('status');
  await expect(status).toBeVisible();
  const buttonBounds = (await install.boundingBox())!;
  const statusBounds = (await status.boundingBox())!;
  expect(statusBounds.x).toBeGreaterThanOrEqual(buttonBounds.x + buttonBounds.width);
  expect(statusBounds.y + statusBounds.height / 2).toBeGreaterThanOrEqual(buttonBounds.y);
  expect(statusBounds.y + statusBounds.height / 2).toBeLessThanOrEqual(buttonBounds.y + buttonBounds.height);
});

test('a long version stays readable in the release header and history link on a phone', async ({ page }) => {
  const version = Array(3).fill(Number.MAX_SAFE_INTEGER).join('.');
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto(`${fixture.origin}/?locale=en&version=${version}`);
  const header = page.getByRole('banner');
  const history = page.getByRole('region', { name: translate(registryMessages, 'en', 'version_history') });
  const link = history.getByRole('link').filter({ hasText: version });
  for (const container of [header, link]) {
    const value = container.getByText(`v${version}`, { exact: true });
    await expectContained(value, container);
    await expectNoOverflow(value);
  }
  await expectContained(link, history);
  await expectNoPageOverflow(page);
});

// The hero summary breaks inside an unbroken link instead of running past the card, and the install action stays.
for (const width of [360, 1330]) {
  for (const kind of ['short', 'link'] as const) {
    test(`release hero keeps a ${kind} summary whole inside the card at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.goto(`${fixture.origin}/?locale=en&summary=${kind}`);
      const hero = page.getByRole('banner');
      const summary = hero.getByText(summaries[kind], { exact: true });
      await expect(summary).toBeVisible();
      await expectNoOverflow(summary);
      await expectContained(summary, hero);
      const install = hero.getByRole('button', { name: fixtureInstallLabel.en, exact: true });
      await expect(install).toBeVisible();
      await expectContained(install, hero);
      await expectNoPageOverflow(page);
    });
  }
}

// A short range sits beside its target; one too long for the row wraps below it. Neither value is squeezed or cut.
for (const width of [390, 1330]) {
  for (const { range, placement } of [
    { range: 'short', placement: 'beside' },
    { range: 'long', placement: 'below' },
  ] as const) {
    test(`release relations keep the target and its ${range} range readable at ${width}px`, async ({ page }) => {
      const dependency = coreDependencies[range];
      await page.setViewportSize({ width, height: 900 });
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.goto(`${fixture.origin}/?locale=en&range=${range}`);
      const relations = page.getByRole('region', {
        name: translate(registryMessages, 'en', 'dependencies_and_conflicts'),
        exact: true,
      });
      const target = relations.getByRole('term');
      const version = relations.getByRole('definition');
      await expect(target).toHaveText(dependency.targetId);
      await expect(version).toHaveText(dependency.range);
      // A description list groups each term with its definition; that group is the row.
      const row = target.locator('xpath=parent::div');
      for (const value of [target, version]) {
        expect((await bounds(value)).width, 'value keeps its width').toBeGreaterThan(0);
        await expectContained(value, row);
        await expectNoOverflow(value);
      }
      const [targetBox, versionBox] = [await bounds(target), await bounds(version)];
      if (placement === 'beside') {
        expect(versionBox.x, 'range follows the target').toBeGreaterThanOrEqual(targetBox.x + targetBox.width);
        expect(versionBox.y, 'range shares the target line').toBeLessThan(targetBox.y + targetBox.height);
      } else {
        expectAbove(targetBox, versionBox);
      }
      await expectNoPageOverflow(page);
    });
  }
}
