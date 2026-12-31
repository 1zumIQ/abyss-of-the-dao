import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

import { expect, test, type FrameLocator, type Page } from '@playwright/test';
import {
  compileFixtureStyles,
  startStaticReactSpa,
  type StaticReactSpa,
} from '@daoyuan/config/testing/browser-fixture';

let fixture: StaticReactSpa;
let parent: Server;
let parentOrigin: string;

test.beforeAll(async () => {
  test.setTimeout(90_000);
  fixture = await startStaticReactSpa({
    directory: new URL('./fixtures/toast-clearance/', import.meta.url),
    conditions: ['cloudflare', 'style'],
    compiledStyles: await compileFixtureStyles(new URL('./styles.css', import.meta.url)),
  });
  const fixturePort = new URL(fixture.origin).port;
  parent = createServer((_request, response) => {
    response.writeHead(200, { 'Content-Type': 'text/html' });
    response.end(`<!doctype html><style>html,body{margin:0}iframe{border:0;width:100vw;height:100vh}</style><iframe title="Preview fixture" data-src="http://localhost:${fixturePort}/"></iframe>`);
  });
  await new Promise<void>((resolve) => parent.listen(0, '127.0.0.1', resolve));
  parentOrigin = `http://127.0.0.1:${(parent.address() as AddressInfo).port}`;
});

test.afterAll(async () => {
  await new Promise<void>((resolve, reject) => parent.close((error) => error ? reject(error) : resolve()));
  await fixture.close();
});

test.beforeEach(async ({ page }) => {
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url());
    return ['127.0.0.1', 'localhost'].includes(url.hostname) ? route.continue() : route.abort();
  });
  await page.emulateMedia({ reducedMotion: 'reduce' });
});

async function openFixture(page: Page) {
  await page.goto(parentOrigin);
  // Navigate only after the iframe has its final dimensions, so its first media query is accurate.
  await page.locator('iframe[title="Preview fixture"]').evaluate((element: HTMLIFrameElement) => {
    element.src = element.dataset.src!;
  });
  return page.frameLocator('iframe[title="Preview fixture"]');
}

function notification(frame: FrameLocator | Page) {
  const notifications = frame.getByRole('region', { name: 'Notifications', exact: true });
  const options = { name: 'Preview notification', exact: true, includeHidden: true } as const;
  return notifications.getByRole('dialog', options).or(notifications.getByRole('alertdialog', options));
}

async function pressButton(page: Page, frame: FrameLocator, name: string) {
  await frame.getByRole('button', { name, exact: true }).focus();
  await page.keyboard.press('Enter');
}

async function expectClearance(frame: FrameLocator | Page) {
  const preview = frame.getByRole('region', { name: 'Preview', exact: true });
  const toast = notification(frame);
  await expect(toast).toBeVisible();
  await expect.poll(async () => {
    const [dockBox, toastBox] = await Promise.all([preview.boundingBox(), toast.boundingBox()]);
    return dockBox && toastBox ? dockBox.y - (toastBox.y + toastBox.height) : null;
  }).toBeGreaterThan(0);
}

test('toast and compact preview remain reachable while scrolling with motion enabled', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto(fixture.origin);
  await page.getByRole('button', { name: 'Show notification' }).click();
  await page.getByRole('button', { name: 'Show preview' }).click();
  await expectClearance(page);
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await expectClearance(page);
  await page.getByRole('button', { name: 'Expand preview' }).click({ trial: true });
});

test('toast clears a compact preview that arrives in the page HTML and slides into place', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto(`${fixture.origin}/?hydrated`);
  await page.getByRole('button', { name: 'Show notification' }).click();
  await expectClearance(page);
});

test('toast clears a cross-site compact preview first loaded in a narrow frame', async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 800 });
  const frame = await openFixture(page);
  await pressButton(page, frame, 'Show notification');
  await expect(notification(frame)).toBeVisible();
  await pressButton(page, frame, 'Show preview');
  await expectClearance(frame);
  await pressButton(page, frame, 'Expand preview');
  await expect(frame.getByRole('button', { name: 'Collapse preview' })).toBeVisible();
});

test('clearance follows resize and is removed when the preview expands or hides', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const frame = await openFixture(page);
  await pressButton(page, frame, 'Show notification');
  await expect(notification(frame)).toBeVisible();
  await pressButton(page, frame, 'Show preview');
  await expectClearance(frame);
  await page.setViewportSize({ width: 800, height: 800 });
  await expectClearance(frame);

  const toast = notification(frame);
  const expectBottom = async (bottom: number) => expect.poll(async () => {
    const box = await toast.boundingBox();
    return box ? Math.round(800 - box.y - box.height) : null;
  }).toBe(bottom);

  await pressButton(page, frame, 'Expand preview');
  await expect(frame.getByRole('button', { name: 'Collapse preview' })).toBeVisible();
  await expectBottom(24);
  await pressButton(page, frame, 'Collapse preview');
  await expectClearance(frame);

  await pressButton(page, frame, 'Hide preview');
  await expect(frame.getByRole('region', { name: 'Preview', exact: true })).toHaveCount(0);
  await expectBottom(24);
  await pressButton(page, frame, 'Show preview');
  await expectClearance(frame);

  await page.setViewportSize({ width: 390, height: 800 });
  await openFixture(page);
  await pressButton(page, frame, 'Show notification');
  await pressButton(page, frame, 'Show preview');
  await expect(frame.getByRole('button', { name: 'Expand preview' })).toBeHidden();
  await expectBottom(76);
});
