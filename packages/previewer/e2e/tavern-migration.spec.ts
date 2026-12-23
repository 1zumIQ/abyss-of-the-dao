import { expect, test } from '@playwright/test';

import {
  compileFixtureStyles,
  startStaticReactSpa,
  type StaticReactSpa,
} from '@daoyuan/config/testing/browser-fixture';

import { tavernMigrationMessages } from '../src/workshop/maintenance/messages';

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

for (const locale of ['en', 'zh'] as const) {
  for (const width of [320, 1280]) {
    test(`migration records fit their cards at ${width}px in ${locale}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.context().addCookies([{
        name: 'daoyuan.locale', value: locale, url: fixture.origin,
      }]);
      await page.goto(`${fixture.origin}/?scenario=replace`);
      const zh = locale === 'zh';
      const dialog = page.getByRole('dialog');
      await dialog.getByRole('navigation').getByRole('button', { name: zh ? '迁移' : 'Migration', exact: true }).click();
      await dialog.getByRole('group', { name: zh ? '管理' : 'Management' })
        .getByRole('button', { name: zh ? '迁移' : 'Migrate', exact: true }).click();
      const source = dialog.getByRole('radio', { name: /《道渊》v5.2/ });
      const card = dialog.getByRole('listitem').filter({ has: page.getByRole('radio', { name: /《道渊》v5.2/ }) });
      const packages = card.getByRole('list', { name: zh ? '扩展' : 'Extensions' });
      await expect(packages.getByRole('listitem')).toHaveCount(4);
      await source.scrollIntoViewIfNeeded();

      const bounds = await card.boundingBox();
      if (bounds === null) throw new Error('Current installation is unavailable');
      for (const content of [
        source,
        card.getByText(zh ? '已关联' : 'Linked', { exact: true }),
        ...await packages.getByRole('listitem').all(),
      ]) {
        const box = await content.boundingBox();
        if (box === null) throw new Error('Installation content is unavailable');
        expect(box.x).toBeGreaterThanOrEqual(bounds.x);
        expect(box.x + box.width).toBeLessThanOrEqual(bounds.x + bounds.width);
        expect(await content.evaluate((element) => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1);
      }
      await source.click();
      await expect(dialog.getByRole('link', { name: zh ? '前往本地预览' : 'Open Local Preview' })).toBeVisible();
    });
  }
}

for (const width of [320, 1280]) {
  test(`the reset confirmation shows every kept book whole at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 700 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.context().addCookies([{ name: 'daoyuan.locale', value: 'en', url: fixture.origin }]);
    await page.goto(`${fixture.origin}/?scenario=shared`);
    const settings = page.getByRole('dialog');
    await settings.getByRole('navigation').getByRole('button', { name: 'Migration', exact: true }).click();
    await settings.getByRole('group', { name: 'Management' }).getByRole('button', { name: /^Reset( |\(|$)/ }).click();
    await settings.getByRole('button', { name: 'Prepare reset' }).click();

    const confirmation = page.getByRole('dialog', { name: tavernMigrationMessages.en['reset.confirmTitle'] });
    const names = confirmation.getByRole('list', { name: /^Not deleted: 24\./ }).getByRole('listitem');
    await expect(names).toHaveCount(24);
    await expect(confirmation).not.toContainText('current-0001');
    await expect(confirmation.getByRole('button', { name: tavernMigrationMessages.en['reset.confirm'] })).toBeInViewport({ ratio: 1 });
    // A long list scrolls inside the dialog (its last row may round by a fraction of a pixel), and no name is cut off sideways.
    await names.last().scrollIntoViewIfNeeded();
    await expect(names.last()).toBeInViewport({ ratio: 0.95 });
    await expect(names.last()).toContainText('123e4567-e89b-42d3-a456-426614174023');
    expect(await names.last().evaluate((element) => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1);
    await expect(confirmation.getByRole('button', { name: tavernMigrationMessages.en['reset.confirm'] })).toBeInViewport({ ratio: 1 });
  });
}
