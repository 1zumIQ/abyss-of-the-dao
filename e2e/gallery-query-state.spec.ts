import { expect, test } from '@playwright/test';

test('restores gallery sorting from a direct URL and keeps the switch in sync', async ({ page }) => {
  await page.goto('/v53?sort=ranked');
  await page.getByRole('button', { name: "Open filters and settings" }).click();

  const randomSort = page.getByRole('radio', { name: 'Random sortinging' });
  const rankedSort = page.getByRole('radio', { name: "Weekly popularity sorting" });

  await expect(rankedSort).toBeChecked();
  await expect(randomSort).not.toBeChecked();

  await randomSort.click();
  await expect(page).toHaveURL(/\/v53$/u);
  await expect(randomSort).toBeChecked();

  await rankedSort.click();
  await expect(page).toHaveURL(/\/v53\?sort=ranked$/u);
  await expect(rankedSort).toBeChecked();
});
