import { expect, test } from '@playwright/test';

import {
  compileFixtureStyles,
  startStaticReactSpa,
  type StaticReactSpa,
} from '@daoyuan/config/testing/browser-fixture';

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
  for (const width of [320, 360, 1280]) {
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
      await dialog.getByRole('group', { name: zh ? '扩展管理' : 'Extension management' })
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
