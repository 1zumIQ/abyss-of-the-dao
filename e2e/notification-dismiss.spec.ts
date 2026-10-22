import { fileURLToPath } from 'node:url';

import { expect, test, type Page } from '@playwright/test';

/* CSS fixture: the list's sibling open/dismiss controls use their owning styles.
   Actor, session and mutation behavior are covered by the notification UI tests. */
const noticeTitle = 'Service update';
const longNoticeTitle = 'Workshop maintenance: save your work before the scheduled service interruption tonight';
const activePollTitle = 'Choose the next illustration';
const dismissLabel = `Dismiss notification: ${noticeTitle}`;

function entry(title: string, activePoll = false) {
  return `
    <li class="c-notifications__entry">
      <button type="button" class="c-notifications__item" data-unread="true" ${activePoll ? 'data-active-poll="true"' : ''}>
        <span class="c-notifications__dot" aria-hidden="true"></span>
        <span class="c-notifications__item-body">
          <span class="c-notifications__item-title">${title}</span>
          <span class="c-notifications__metadata">
            <span class="c-notifications__chip">Everyone</span>
            <span class="c-notifications__sr">Unread</span>
            ${activePoll ? '<span class="c-notifications__chip c-notifications__chip--active">Voting open</span>' : ''}
          </span>
        </span>
        <svg aria-hidden="true" class="c-notifications__item-chevron" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="m9 18 6-6-6-6"/></svg>
      </button>
      <button type="button" class="c-notifications__nav c-notifications__dismiss" aria-label="Dismiss notification: ${title}" ${activePoll ? 'disabled' : ''}>
        <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 6 6 18M6 6l12 12"/></svg>
      </button>
    </li>
  `;
}

async function renderList(page: Page, mobileLongList = false) {
  await page.setContent(`
    <!doctype html><html lang="en"><head>
      <meta name="viewport" content="width=device-width, initial-scale=1" />
      <title>Notification dismiss fixture</title>
    </head><body>
      <main style="width:min(24rem,calc(100vw - 2rem));margin:4rem auto;">
        <section class="c-notification-popover${mobileLongList ? ' c-notifications c-notifications--drawer' : ''}" aria-label="Notifications">
          <div class="c-notifications__header"><h1 class="c-notifications__title">Notifications</h1></div>
          <div class="c-notifications__scroll"><div class="c-notifications__list-view">
            <ul class="c-notifications__list">${entry(noticeTitle)}${entry(longNoticeTitle)}${entry(activePollTitle, true)}${mobileLongList ? Array.from({ length: 16 }, (_, index) => entry(`Older notice ${index + 1}`)).join('') : ''}</ul>
            <div class="c-notifications__more c-notifications__more--end"><p class="c-notifications__more-end">No more notifications.</p></div>
          </div></div>
        </section>
        <button type="button" style="margin-top:1rem;">After notifications</button>
      </main>
    </body></html>
  `);
  await page.addStyleTag({ content: `
    body { margin: 0; background: var(--bg); color: var(--text); font-family: sans-serif; }
    button { font: inherit; }
    button:disabled { pointer-events: none; opacity: 0.5; }
    .c-notifications__dismiss { display: inline-flex; align-items: center; justify-content: center; width: 2rem; height: 2rem; padding: 0; border: 0.0625rem solid transparent; border-radius: 0.5rem; background: transparent; color: inherit; }
  ` });
  for (const path of [
    '../packages/ui/src/styles/tokens.css',
    '../packages/notifications/src/ui/notification-center.css',
  ]) {
    await page.addStyleTag({ path: fileURLToPath(new URL(path, import.meta.url)) });
  }
  await page.emulateMedia({ reducedMotion: 'reduce' });
}

async function expectAlignedActions(page: Page) {
  for (const title of [noticeTitle, longNoticeTitle, activePollTitle]) {
    const open = page.getByRole('button', { name: new RegExp(`^${title}`) });
    const dismiss = page.getByRole('button', { name: `Dismiss notification: ${title}`, exact: true });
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
    const end = page.getByText('No more notifications.', { exact: true });
    await end.scrollIntoViewIfNeeded();
    await expect(end).toBeInViewport({ ratio: 1 });
    const last = page.getByRole('button', { name: /^Older notice 16/ });
    const [lastBox, endBox] = await Promise.all([last.boundingBox(), end.boundingBox()]);
    expect(lastBox).not.toBeNull();
    expect(endBox).not.toBeNull();
    const gap = endBox!.y - lastBox!.y - lastBox!.height;
    expect(gap, 'the end note follows the final notification without overlap').toBeGreaterThanOrEqual(0);
    expect(gap, 'the mobile end note stays close to the final notification').toBeLessThanOrEqual(8);
  });
});
