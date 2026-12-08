import { expect, test, type Page } from '@playwright/test';
import {
  expectContained,
  expectContainedHorizontally,
  expectNoOverflow,
  expectNoPageOverflow,
  settleAnimations,
  type Box,
} from '@daoyuan/config/testing/browser-geometry';
import { translate, type MessageParameters } from '@daoyuan/i18n/core';

import { notificationRecipientDirectoryCodec } from '../src/contracts';
import { messages as administrationMessages } from '../src/administration/ui/messages';
import { notificationMessages } from '../src/ui/messages';
import { startNotificationFixture } from './fixtures/center/server';

let fixture: Awaited<ReturnType<typeof startNotificationFixture>>;
test.beforeAll(async () => { fixture = await startNotificationFixture(); });
test.afterAll(async () => { await fixture.close(); });

const t = (key: keyof typeof notificationMessages.en, parameters?: MessageParameters) =>
  translate(notificationMessages, 'en', key, parameters);
const administration = (key: keyof typeof administrationMessages.en, parameters?: MessageParameters) =>
  translate(administrationMessages, 'en', key, parameters);

// The fixture's title without a break opportunity and its picked recipients.
const unbrokenTitle = 'https://workshop.example/announcements/illustration-pipeline-maintenance-window-and-asset-storage-migration';
const recipients = [
  { name: '铸魂之材工匠遗留的一箱手制器具与旧日星图残卷的守护者', username: 'artisan' },
  { name: 'MidnightLanternKeeperOfTheEasternArchiveReadingRoom', username: 'lantern' },
  { name: 'Mei', username: 'mei' },
];

/** The layout viewport, without a scrollbar. */
async function viewport(page: Page): Promise<Box> {
  return page.evaluate(() => ({
    x: 0, y: 0, width: document.documentElement.clientWidth, height: document.documentElement.clientHeight,
  }));
}

test.describe('notification popover on a landscape phone', () => {
  test.use({ viewport: { width: 667, height: 375 }, isMobile: false, hasTouch: false });

  test('fits the screen beside the bell and scrolls a long list inside it', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(`${fixture.origin}/?mode=popover&long`);
    const popover = page.getByRole('dialog', { name: t('notifications'), exact: true });
    await expect(popover).toBeVisible();
    await settleAnimations(page);
    await expectContained(popover, await viewport(page));

    // The end of the list is reached inside the popover, with its title still on screen.
    const end = popover.getByText(t('allCaughtUp'), { exact: true });
    await end.scrollIntoViewIfNeeded();
    await expect(end).toBeInViewport({ ratio: 1 });
    await expect(popover.getByRole('heading', { name: t('notifications'), exact: true })).toBeInViewport({ ratio: 1 });
  });
});

test.describe('notification drawer on a narrow phone', () => {
  test.use({ viewport: { width: 360, height: 780 }, isMobile: true, hasTouch: true });

  test('wraps a title without break opportunities instead of clipping it sideways', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(`${fixture.origin}/?mode=drawer-list&unbroken`);
    const title = page.getByText(unbrokenTitle, { exact: true });
    await expect(title).toBeVisible();
    const size = await title.evaluate((element) => ({ scrollWidth: element.scrollWidth, clientWidth: element.clientWidth }));
    expect(size.scrollWidth, 'the title fits its width').toBeLessThanOrEqual(size.clientWidth);
    await expectNoPageOverflow(page);
  });
});

test.describe('notification recipient picker on a narrow phone', () => {
  test.use({ viewport: { width: 360, height: 780 }, isMobile: true, hasTouch: true });

  test('keeps a search match with a long name and username inside the form', async ({ page }) => {
    const person = {
      discordId: '100000000000000004', publisherId: 'pub_v1_archive',
      displayName: 'MidnightLanternKeeperOfTheEasternArchive', username: 'eastern_archive_lantern_keeper',
    };
    await page.route('**/api/admin/notifications/people?*', (route) => route.fulfill({
      json: notificationRecipientDirectoryCodec.encode({
        people: [person], roles: { moderator: 0, admin: 1 },
        sender: { key: 'administrator:pub_v1_archive', kind: 'administrator', name: person.displayName, username: person.username },
      }),
    }));
    await page.goto(`${fixture.origin}/?mode=recipients`);
    await page.getByRole('combobox', { name: administration('addRecipient') }).fill('lantern');
    const match = page.getByRole('option', { name: person.username });
    await expectContainedHorizontally(match, page.getByRole('main'));
    await expectNoOverflow(match);
  });

  test('keeps long recipient names and their remove buttons inside the chips', async ({ page }) => {
    await page.goto(`${fixture.origin}/?mode=recipients`);
    await expect(page.getByRole('combobox', { name: administration('addRecipient'), exact: true })).toBeVisible();
    const form = page.getByRole('main');
    for (const { name, username } of recipients) {
      // The chip's tooltip names the account.
      const chip = page.getByTitle(`@${username}`, { exact: true });
      await expectNoOverflow(chip);
      await expectContained(chip, form);
      await expectContained(chip.getByRole('button', { name: administration('removeRecipient', { name }), exact: true }), chip);
    }
    await expectNoPageOverflow(page);
  });
});
