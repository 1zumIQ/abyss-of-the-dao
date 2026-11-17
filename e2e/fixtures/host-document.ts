import type { Page } from '@playwright/test';

const HOST_PATH = '/__e2e__/host-document';

/**
 * Opens a host page on the app origin that runs none of the app's scripts.
 * Replacing a live app document with `setContent` races its hydration, which
 * re-renders the app over the host markup.
 */
export async function openHostDocument(page: Page, html: string): Promise<void> {
  // A Tavern page declares a device-width viewport; phone emulation needs it.
  const body = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">${
    html.trim().replace(/^<!doctype html>/iu, '')
  }`;
  await page.route(`**${HOST_PATH}`, (route) => route.fulfill({
    body,
    contentType: 'text/html; charset=utf-8',
  }));
  await page.goto(HOST_PATH);
}
