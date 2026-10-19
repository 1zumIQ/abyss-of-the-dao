import { expect, test } from '@playwright/test';

test('restores gallery sorting from a direct URL and keeps the switch in sync', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/v53?sort=ranked');
  const options = page.getByRole('radio');
  await expect(page.getByRole('radio', { checked: true })).toHaveCount(1);
  const selectedIndex = await options.evaluateAll((radios) => (
    radios.findIndex((radio) => radio.getAttribute('aria-checked') === 'true')
  ));
  const selectedSort = options.nth(selectedIndex);
  const otherSort = options.nth(selectedIndex === 0 ? 1 : 0);

  await otherSort.click();
  await expect(page).toHaveURL((url) => (
    url.pathname === '/v53' && url.searchParams.get('sort') !== 'ranked'
  ));
  await expect(otherSort).toBeChecked();
  await expect(selectedSort).not.toBeChecked();

  await selectedSort.click();
  await expect(page).toHaveURL(/\/v53\?sort=ranked$/u);
  await expect(selectedSort).toBeChecked();
  await expect(otherSort).not.toBeChecked();
});
