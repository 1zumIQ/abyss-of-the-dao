import { expect, test, type Page } from '@playwright/test';

import { bounds, expectAligned, expectContainedHorizontally, expectNoOverflow } from '@daoyuan/config/testing/browser-geometry';
import {
  compileFixtureStyles,
  startStaticReactSpa,
  type StaticReactSpa,
} from '@daoyuan/config/testing/browser-fixture';
import { translate, type Locale } from '@daoyuan/i18n/core';

import type { Scenario } from './fixtures/tavern-migration/app';
import { tavernMigrationMessages } from '../src/workshop/maintenance/messages';
import { tavernMigrationSectionMessages } from '../src/workshop/maintenance/section-messages';

let fixture: StaticReactSpa;

test.beforeAll(async () => {
  const directory = new URL('./fixtures/tavern-migration/', import.meta.url);
  fixture = await startStaticReactSpa({
    directory,
    conditions: ['cloudflare', 'style'],
    compiledStyles: await compileFixtureStyles(new URL('styles.css', directory)),
  });
});

test.afterAll(async () => { await fixture?.close(); });

async function openManagement(page: Page, locale: Locale, scenario: Scenario) {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.context().addCookies([{ name: 'daoyuan.locale', value: locale, url: fixture.origin }]);
  await page.goto(`${fixture.origin}/?scenario=${scenario}`);
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('navigation').getByRole('button', { name: tavernMigrationSectionMessages[locale].label }).click();
  const views = dialog.getByRole('group', { name: tavernMigrationMessages[locale].views });
  return { dialog, views };
}

for (const locale of ['en', 'zh'] as const) {
  const copy = tavernMigrationMessages[locale];
  for (const width of [320, 1280]) {
    test(`management labels stay on one line with their counts at ${width}px in ${locale}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      const { views } = await openManagement(page, locale, 'shared');
      const buttons = views.getByRole('button');
      const extensions = views.getByRole('button', { name: copy['view.installations'] });
      const factoryReset = views.getByRole('button', { name: copy['view.global-reset'] });
      await expect(extensions).toContainText(/\d{2}/u);
      await expect(factoryReset).toBeVisible();
      await expectNoOverflow(views);
      // Every line of text and its badge must fit across the middle of the button.
      const misplaced = await buttons.evaluateAll((items) => items.filter((item) => {
        const box = item.getBoundingClientRect();
        const middle = box.top + box.height / 2;
        const content = document.createRange();
        content.selectNodeContents(item);
        return [...content.getClientRects()].some((rect) => rect.height > 1 && (
          rect.left < box.left || rect.right > box.right || rect.top > middle || rect.bottom < middle
        ));
      }).map((item) => item.textContent));
      expect(misplaced).toEqual([]);
      if (locale === 'zh' || width === 1280) {
        expectAligned(await bounds(extensions), await bounds(factoryReset), 'centerY');
      }
    });

    test(`migration records fit their cards at ${width}px in ${locale}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      const { dialog, views } = await openManagement(page, locale, 'replace');
      await views.getByRole('button', { name: copy['view.migrate'], exact: true }).click();
      const source = dialog.getByRole('radio', { name: /《道渊》v5.2/ });
      const card = dialog.getByRole('listitem').filter({ has: page.getByRole('radio', { name: /《道渊》v5.2/ }) });
      const packages = card.getByRole('list', { name: copy.packages });
      await expect(packages.getByRole('listitem')).toHaveCount(4);
      await source.scrollIntoViewIfNeeded();

      const cardBounds = await bounds(card);
      for (const content of [
        source,
        card.getByText(copy['status.bound'], { exact: true }),
        ...await packages.getByRole('listitem').all(),
      ]) {
        await expectContainedHorizontally(content, cardBounds);
        expect(await content.evaluate((element) => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1);
      }
      await source.click();
      await expect(dialog.getByRole('link', { name: copy['migrate.review'] })).toBeVisible();
    });
  }
}

for (const width of [320, 1280]) {
  test(`the reset confirmation shows every kept book whole at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 700 });
    const { dialog: settings, views } = await openManagement(page, 'en', 'shared');
    const copy = tavernMigrationMessages.en;
    await views.getByRole('button', { name: copy['view.reset'] }).filter({ hasNotText: copy['view.global-reset'] }).click();
    await settings.getByRole('button', { name: copy['reset.button'] }).click();

    const confirmation = page.getByRole('dialog', { name: copy['reset.confirmTitle'] });
    const kept = translate(tavernMigrationMessages, 'en', 'reset.kept', { count: 24 });
    const names = confirmation.getByRole('list', { name: kept }).getByRole('listitem');
    await expect(names).toHaveCount(24);
    await expect(confirmation).not.toContainText('current-0001');
    await expect(confirmation.getByRole('button', { name: copy['reset.confirm'] })).toBeInViewport({ ratio: 1 });
    // A long list scrolls inside the dialog (its last row may round by a fraction of a pixel), and no name is cut off sideways.
    await names.last().scrollIntoViewIfNeeded();
    await expect(names.last()).toBeInViewport({ ratio: 0.95 });
    await expect(names.last()).toContainText('123e4567-e89b-42d3-a456-426614174023');
    expect(await names.last().evaluate((element) => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1);
    await expect(confirmation.getByRole('button', { name: copy['reset.confirm'] })).toBeInViewport({ ratio: 1 });
  });
}
