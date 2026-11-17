import { expect, test, type Page } from '@playwright/test';

import { translate, type MessageParameters } from '@daoyuan/i18n/core';

import { notificationMessages } from '../src/ui/messages';
import { startNotificationFixture } from './fixtures/center/server';

let fixture: Awaited<ReturnType<typeof startNotificationFixture>>;
test.beforeAll(async () => { fixture = await startNotificationFixture(); });
test.afterAll(async () => { await fixture.close(); });
const noticeTitle = 'Service update';
const longNoticeTitle = 'Workshop maintenance: save your work before the scheduled service interruption tonight';
const activePollTitle = 'Choose the next illustration';
const t = (key: keyof typeof notificationMessages.en, parameters?: MessageParameters) =>
  translate(notificationMessages, 'en', key, parameters);
const dismissName = (title: string) => t('dismiss', { title });
const dismissLabel = dismissName(noticeTitle);

async function renderList(page: Page, mobileLongList = false) {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`${fixture.origin}/?mode=list${mobileLongList ? '&long' : ''}`);
  await expect(page.getByRole('button', { name: dismissLabel, exact: true })).toBeAttached();
}

async function expectAlignedActions(page: Page) {
  for (const title of [noticeTitle, longNoticeTitle, activePollTitle]) {
    const open = page.getByRole('button', { name: new RegExp(`^${title}`) });
    const dismiss = page.getByRole('button', { name: dismissName(title), exact: true });
    const [chevron, close] = await Promise.all([open.locator('svg').boundingBox(), dismiss.locator('svg').boundingBox()]);
    expect(chevron).not.toBeNull();
    expect(close).not.toBeNull();
    expect(Math.abs(chevron!.y + chevron!.height / 2 - close!.y - close!.height / 2), `${title}: action icons share the row center`).toBeLessThan(1);
    expect(chevron!.x + chevron!.width, `${title}: the action icons do not overlap`).toBeLessThanOrEqual(close!.x);
  }
}

test.describe('notification dismiss on desktop', () => {
  test.use({ viewport: { width: 1280, height: 900 }, isMobile: false, hasTouch: false });

  test('reveals on hover and keyboard focus, and hides after leaving the entry', async ({ page }) => {
    await renderList(page);
    const dismiss = page.getByRole('button', { name: dismissLabel, exact: true });
    const notice = page.getByRole('button', { name: new RegExp(`^${noticeTitle}`) });

    // Opacity is the paint contract: Playwright's toBeVisible also matches opacity: 0.
    await expect(dismiss).toHaveCSS('opacity', '0');
    await notice.hover();
    await expect(dismiss).toHaveCSS('opacity', '1');
    await expectAlignedActions(page);
    await page.mouse.move(0, 0);
    await expect(dismiss).toHaveCSS('opacity', '0');

    await page.keyboard.press('Tab');
    await expect(notice).toBeFocused();
    await expect(dismiss).toHaveCSS('opacity', '1');
    await page.keyboard.press('Tab');
    await expect(dismiss).toBeFocused();
    await expect(dismiss).toHaveCSS('opacity', '1');
    await page.getByRole('button', { name: 'After notifications', exact: true }).focus();
    await expect(dismiss).toHaveCSS('opacity', '0');
  });
});

test.describe('notification dismiss on mobile', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test('keeps dismiss visible without hover', async ({ page }) => {
    await renderList(page);
    const dismiss = page.getByRole('button', { name: dismissLabel, exact: true });
    await expect(dismiss).toBeVisible();
    await expect(dismiss).toHaveCSS('opacity', '1');
    await expectAlignedActions(page);
  });

  test('keeps the end note close to the final notification after scrolling', async ({ page }) => {
    await renderList(page, true);
    const end = page.getByText(t('allCaughtUp'), { exact: true });
    await end.scrollIntoViewIfNeeded();
    await expect(end).toBeInViewport({ ratio: 1 });
    const last = page.getByRole('button', { name: /^Older notice 16/ });
    const [lastBox, endBox] = await Promise.all([last.boundingBox(), end.boundingBox()]);
    expect(lastBox).not.toBeNull();
    expect(endBox).not.toBeNull();
    const gap = endBox!.y - lastBox!.y - lastBox!.height;
    expect(gap, 'the end note follows the final notification without overlap').toBeGreaterThanOrEqual(0);
    expect(gap, 'the mobile end note stays closer than a notification row').toBeLessThan(lastBox!.height);
  });
});
