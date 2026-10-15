import { fileURLToPath } from 'node:url';

import { expect, test, type Page } from '@playwright/test';

/* CSS fixture: the list's sibling open/dismiss controls use their owning styles.
   Actor, session and mutation behavior are covered by the notification UI tests. */
const noticeTitle = 'Service update';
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

async function renderList(page: Page) {
  await page.setContent(`
    <!doctype html><html lang="en"><head>
      <meta name="viewport" content="width=device-width, initial-scale=1" />
      <title>Notification dismiss fixture</title>
    </head><body>
      <main style="width:min(24rem,calc(100vw - 2rem));margin:4rem auto;">
        <section class="c-notification-popover" aria-label="Notifications">
          <div class="c-notifications__header"><h1 class="c-notifications__title">Notifications</h1></div>
          <ul class="c-notifications__list">${entry(noticeTitle)}${entry(activePollTitle, true)}</ul>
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
  });
});
