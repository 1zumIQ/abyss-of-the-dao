import { expect, test, type Locator, type Page } from '@playwright/test';

import { startSharedToastFixture } from '../apps/workshop/tooling/browser-fixtures/shared-toast/server';
import type { StaticReactSpa } from '../apps/workshop/tooling/browser-fixtures/navigation/static-react-spa';

let fixture: StaticReactSpa;
test.use({ isMobile: false, hasTouch: false });
test.beforeAll(async () => {
  fixture = await startSharedToastFixture();
});
test.afterAll(async () => { await fixture?.close(); });

async function openFixture(page: Page, theme = 'dark') {
  await page.goto(`${fixture.origin}/?theme=${theme}`);
  await expect(page.getByRole('heading', { name: 'Shared toast preview' })).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
}

function notification(page: Page, name: string) {
  const viewport = page.getByRole('region', { name: 'Notifications', exact: true });
  const options = { name, exact: true, includeHidden: true };
  return viewport.getByRole('dialog', options).or(viewport.getByRole('alertdialog', options));
}

async function expectReachable(locator: Locator) {
  await expect(locator).toBeInViewport({ ratio: 1 });
  await locator.click({ trial: true });
}

async function stackGeometry(page: Page) {
  const boxes = await Promise.all(['Info notification', 'Success notification', 'Warning notification']
    .map((name) => notification(page, name).boundingBox()));
  expect(boxes.every(Boolean)).toBe(true);
  return boxes.map((box) => box!).sort((a, b) => a.y - b.y);
}

async function expectStackCollapsed(page: Page) {
  await expect.poll(async () => {
    const boxes = await stackGeometry(page);
    return boxes[0]!.y < boxes[2]!.y && boxes[0]!.y + boxes[0]!.height > boxes[2]!.y;
  }, 'stacked toasts should show overlapping peeks').toBe(true);
}

async function expectStackExpanded(page: Page) {
  await expect.poll(async () => {
    const boxes = await stackGeometry(page);
    return boxes.slice(1).every((box, index) => boxes[index]!.y + boxes[index]!.height < box.y);
  }, 'hovering or focusing notifications should separate all toasts').toBe(true);
}

for (const { label, viewport, theme } of [
  { label: 'desktop', viewport: { width: 1280, height: 900 }, theme: 'dark' },
  { label: 'mobile', viewport: { width: 390, height: 844 }, theme: 'light' },
]) {
  test(`error toast actions remain usable without exposing diagnostics on ${label}`, async ({ page, context }) => {
    await page.setViewportSize(viewport);
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await openFixture(page, theme);
    await page.getByRole('button', { name: 'Show directory failure', exact: true }).click();
    const toast = notification(page, 'Directory connection failed');
    const retry = toast.getByRole('button', { name: 'Retry public directory', exact: true, includeHidden: true });
    const copy = toast.getByRole('button', { name: 'Copy error', exact: true, includeHidden: true });
    await expect(copy).toBeVisible();
    await expect(toast.getByText('Diagnostics', { exact: true })).toHaveCount(0);
    await expect(toast).not.toContainText('6bff2d41-52c7-4ef8-b604-ff6c8168d75d');
    await expectReachable(retry);
    await expectReachable(copy);
    const [retryBox, copyBox] = await Promise.all([retry.boundingBox(), copy.boundingBox()]);
    if (label === 'mobile') {
      for (const box of [retryBox!, copyBox!]) {
        expect(Math.min(box.width, box.height), 'mobile toast actions keep touch targets').toBeGreaterThanOrEqual(44);
      }
    } else {
      expect(copyBox!.height, 'desktop toast actions share one control height').toBe(retryBox!.height);
    }
    await copy.click();
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toContain('DIRECTORY_UNAVAILABLE');
    const copied = toast.getByRole('button', { name: /^Copied/u, includeHidden: true });
    await expect(copied).toBeVisible();
    await expectReachable(copied);
    await retry.click();
    await expect(page.getByRole('status').filter({ hasText: 'Directory retries:' })).toHaveText('Directory retries: 1');
    await toast.getByRole('button', { name: 'Close', exact: true, includeHidden: true }).click();
    await expect(toast).toBeHidden();
  });
}

for (const { label, viewport } of [
  { label: 'desktop', viewport: { width: 1280, height: 900 } },
  { label: 'mobile', viewport: { width: 375, height: 812 } },
]) {
  test(`toast close sits top-right beside the title on ${label}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await openFixture(page);
    await page.getByRole('button', { name: 'Show info', exact: true }).click();
    const toast = notification(page, 'Info notification');
    const close = toast.getByRole('button', { name: 'Close', exact: true, includeHidden: true });
    await expectReachable(close);
    const [toastBox, titleBox, closeBox] = await Promise.all([
      toast.boundingBox(),
      toast.getByText('Info notification', { exact: true }).boundingBox(),
      close.boundingBox(),
    ]);
    if (label === 'mobile') {
      expect(Math.min(closeBox!.width, closeBox!.height), 'mobile toast close keeps a touch target').toBeGreaterThanOrEqual(44);
    } else {
      expect(Math.max(closeBox!.width, closeBox!.height), 'desktop toast close keeps the compact button scale').toBeLessThan(44);
    }
    expect(closeBox!.x, 'close stays clear of the title').toBeGreaterThanOrEqual(titleBox!.x + titleBox!.width);
    expect(closeBox!.y, 'close starts level with the title').toBeLessThan(titleBox!.y + titleBox!.height);
    expect(closeBox!.x + closeBox!.width, 'close stays inside the toast').toBeLessThanOrEqual(toastBox!.x + toastBox!.width);
    expect(closeBox!.y, 'close stays inside the toast').toBeGreaterThanOrEqual(toastBox!.y);
    await close.click();
    await expect(toast).toBeHidden();
  });
}

test('toast stack peeks, expands on hover and focus, and collapses after both leave', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await openFixture(page);
  await page.getByRole('button', { name: 'Show stack', exact: true }).click();
  await page.mouse.move(0, 0);
  await expectStackCollapsed(page);
  const front = notification(page, 'Warning notification');
  await front.hover();
  await expectStackExpanded(page);
  await page.mouse.move(0, 0);
  await expectStackCollapsed(page);
  await page.keyboard.press('F6');
  await expect(page.getByRole('region', { name: 'Notifications', exact: true })).toBeFocused();
  await expectStackExpanded(page);
  await page.getByRole('button', { name: 'Focus outside notifications', exact: true }).focus();
  await expectStackCollapsed(page);
});
