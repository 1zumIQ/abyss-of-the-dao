import { devices, expect, test } from '@playwright/test';

import { startStaticReactSpa, type StaticReactSpa } from './static-react-spa';

let fixture: StaticReactSpa;

test.use({ ...devices['Pixel 7'] });

test.beforeAll(async () => {
  fixture = await startStaticReactSpa({
    directory: new URL('../preview-panel/', import.meta.url),
    conditions: ['cloudflare', 'style'],
    stylesheet: new URL('../../../src/app/globals.css', import.meta.url),
  });
});

test.afterAll(async () => { await fixture?.close(); });

test('a hidden expanded mobile preview leaves outside taps and the tab bar intact', async ({ page }) => {
  await page.addInitScript(() => {
    const original = document.startViewTransition.bind(document);
    let transitions = 0;
    Object.defineProperty(window, 'previewTransitionCount', { get: () => transitions });
    document.startViewTransition = (...args) => {
      transitions += 1;
      return original(...args);
    };
  });
  await page.goto(fixture.origin);
  await expect(page.getByRole('button', { name: 'Collapse preview', exact: true })).toBeHidden();
  await page.getByRole('button', { name: 'Outside action', exact: true }).tap();
  await expect(page.getByRole('status').filter({ hasText: 'Outside actions: 1' })).toBeVisible();
  expect(await page.evaluate((): unknown => Reflect.get(window, 'previewTransitionCount'))).toBe(0);
  const tabs = page.getByRole('navigation', { name: 'Workshop tabs' });
  await expect(tabs).toBeVisible();
  await expect(tabs).toBeInViewport();
});
