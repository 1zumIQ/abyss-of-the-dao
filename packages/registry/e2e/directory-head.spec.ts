import { expect, test } from '@playwright/test';
import { compileFixtureStyles, startStaticReactSpa, type StaticReactSpa } from '@daoyuan/config/testing/browser-fixture';
import { bounds, expectAligned, expectContainedHorizontally, expectNoOverflow } from '@daoyuan/config/testing/browser-geometry';
import { translate } from '@daoyuan/i18n/core';

import { registryMessages } from '../src/messages/index';

let fixture: StaticReactSpa;
// Just above the 40rem phone breakpoint, with the sidebar open: the narrowest desktop main column.
test.use({ isMobile: false, hasTouch: false, viewport: { width: 641, height: 900 } });
test.beforeAll(async () => {
  fixture = await startStaticReactSpa({
    directory: new URL('./fixtures/directory-head/', import.meta.url),
    conditions: ['cloudflare', 'style'],
    compiledStyles: await compileFixtureStyles(new URL('./styles.css', import.meta.url)),
  });
});
test.afterAll(async () => { await fixture?.close(); });

const t = (key: keyof typeof registryMessages.en) => translate(registryMessages, 'en', key);

test('a card without a thumbnail shows its version once on the placeholder', async ({ page }) => {
  await page.goto(fixture.origin);
  const card = page.getByRole('article').first();
  await card.hover();
  const version = card.getByText('v1.0.0', { exact: true });
  await expect(version).toHaveCount(1);
  await expect(version).toBeVisible();
  await expect(version).toHaveAttribute('title', 'v1.0.0');
});

test('a long search stays readable and removable inside its filter chip', async ({ page }) => {
  const query = 'ReleaseNote'.repeat(7);
  await page.goto(`${fixture.origin}/?query=${query}`);
  const filters = page.getByRole('group', { name: t('active_filters') });
  const chip = filters.getByRole('button').filter({ hasText: query });
  await expectNoOverflow(chip);
  await expectContainedHorizontally(chip, filters);
  await chip.click();
  await expect(filters).toBeHidden();
});

test('the directory title keeps its work count inside a narrow main column', async ({ page }) => {
  await page.goto(fixture.origin);
  const list = page.getByRole('region', { name: t('directory_content'), exact: true });
  const heading = page.getByRole('heading', { level: 1, name: t('public_directory'), exact: true });
  const count = list.getByRole('paragraph').filter({ hasText: t('official_dlc_and_community_mod') });
  await expect(count).toBeVisible();
  await page.evaluate(() => document.fonts.ready);

  await expectContainedHorizontally(count, list);
  const [headingBox, countBox] = await Promise.all([bounds(heading), bounds(count)]);
  // The count follows the heading while both fit on one line, and otherwise wraps under it.
  if (countBox.y >= headingBox.y + headingBox.height) expectAligned(countBox, headingBox, 'left');
  else expect(countBox.x).toBeGreaterThanOrEqual(headingBox.x + headingBox.width);
});
