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
      await dialog.getByRole('group', { name: zh ? '安装视图' : 'Installation views' })
        .getByRole('button', { name: zh ? '迁移' : 'Migrate', exact: true }).click();
      const remove = page.getByRole('button', { name: zh ? '删除当前安装' : 'Delete current installation', exact: true });
      await expect(remove).toBeEnabled();
      const card = dialog.getByRole('list').filter({ has: remove }).last();
      const packages = card.getByRole('list', { name: zh ? '扩展' : 'Extensions' });
      await expect(packages.getByRole('listitem')).toHaveCount(4);
      await remove.scrollIntoViewIfNeeded();

      const bounds = await card.boundingBox();
      if (bounds === null) throw new Error('Current installation is unavailable');
      for (const content of [
        remove,
        card.getByText(zh ? '当前角色' : 'This card', { exact: true }),
        card.getByText(zh ? '已连接' : 'Connected', { exact: true }),
        ...await packages.getByRole('listitem').all(),
      ]) {
        const box = await content.boundingBox();
        if (box === null) throw new Error('Installation content is unavailable');
        expect(box.x).toBeGreaterThanOrEqual(bounds.x);
        expect(box.x + box.width).toBeLessThanOrEqual(bounds.x + bounds.width);
        expect(await content.evaluate((element) => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1);
      }
      await expect(remove).toBeInViewport();
    });
  }
}
