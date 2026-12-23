import { expect, test, type Page } from '@playwright/test';
import type { StaticReactSpa } from '@daoyuan/config/testing/browser-fixture';

import { translate } from '@daoyuan/i18n/core';
import { messages } from '../src/authoring/ui/editor/release/messages';
import { startReleaseLayoutFixture } from './fixtures/release-layout/server';

let fixture: StaticReactSpa;
test.beforeAll(async () => { fixture = await startReleaseLayoutFixture(); });
test.afterAll(async () => { await fixture?.close(); });

const changesCard = (page: Page) => page.getByRole('region', { name: 'Changes in this version', exact: true });
const publicationCard = (page: Page) => page.getByRole('region', { name: 'Publication', exact: true });

test('desktop keeps the change list inside its card beside the Publication aside', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.goto(`${fixture.origin}/workshop/drafts/layout/release?large`);
  await changesCard(page).getByRole('button', { name: /^Entries/u }).click();
  const list = changesCard(page).getByRole('list', { name: 'Entries', exact: true });
  await expect(list.getByRole('listitem').first()).toContainText('北冥 · 内门规矩');
  await expect(changesCard(page)).toContainText(translate(messages, 'en', 'releasechanges.showing', {
    value1: 256, value2: 312, value3: messages.en['releasechanges.entries'],
  }));

  const changes = (await changesCard(page).boundingBox())!;
  const publication = (await publicationCard(page).boundingBox())!;
  expect(publication.x).toBeGreaterThanOrEqual(changes.x + changes.width);
  expect(changes.y + changes.height).toBeLessThanOrEqual(1000);
  expect(await list.evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(true);

  await expect(publicationCard(page)).toContainText('1 error to fix. Open Issues, fix it, then validate again.');
  await publicationCard(page).getByRole('button', { name: 'Open issues', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Issues', exact: true })).toBeVisible();
});

test('phone puts the Publication actions first and scrolls categories sideways', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${fixture.origin}/workshop/drafts/layout/release`);
  await expect(changesCard(page).getByRole('listitem').first()).toContainText('Version');

  const changes = (await changesCard(page).boundingBox())!;
  const publication = (await publicationCard(page).boundingBox())!;
  expect(publication.y + publication.height).toBeLessThanOrEqual(changes.y);
  const rail = changesCard(page).getByRole('navigation', { name: 'Change categories', exact: true });
  expect(await rail.evaluate((element) => element.scrollWidth > element.clientWidth)).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
