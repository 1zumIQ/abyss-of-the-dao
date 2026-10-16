import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';

import { expect, test, type Locator, type Page } from '@playwright/test';

import { startSharedToastFixture } from '../apps/workshop/tooling/browser-fixtures/shared-toast/server';
import type { StaticReactSpa } from '../apps/workshop/tooling/browser-fixtures/navigation/static-react-spa';

let fixture: StaticReactSpa;
const screenshots = '/tmp/daoyuan-toast-review';
test.use({ isMobile: false, hasTouch: false });
test.beforeAll(async () => {
  [fixture] = await Promise.all([startSharedToastFixture(), mkdir(screenshots, { recursive: true })]);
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
  await expect.poll(() => locator.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    const clips = [{ top: 0, bottom: innerHeight, left: 0, right: innerWidth }];
    for (let ancestor = element.parentElement; ancestor; ancestor = ancestor.parentElement) {
      const style = getComputedStyle(ancestor);
      if (/auto|scroll|hidden|clip/u.test(`${style.overflowX} ${style.overflowY}`)) clips.push(ancestor.getBoundingClientRect());
    }
    const visible = clips.every((clip) => rect.top >= clip.top - 1 && rect.bottom <= clip.bottom + 1
      && rect.left >= clip.left - 1 && rect.right <= clip.right + 1);
    const target = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
    return visible && (target === element || element.contains(target));
  }), 'the control should remain fully visible and reachable').toBe(true);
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
    const [retryBounds, copyBounds] = await Promise.all([retry.boundingBox(), copy.boundingBox()]);
    expect(retryBounds).not.toBeNull();
    expect(copyBounds).not.toBeNull();
    expect(Math.abs(retryBounds!.y - copyBounds!.y), 'toast actions should align in one row').toBeLessThan(1);
    expect(Math.abs(retryBounds!.height - copyBounds!.height), 'toast actions should share a touch height').toBeLessThan(1);
    await page.mouse.move(0, 0);
    await page.screenshot({ path: resolve(screenshots, `${label}-directory-error.png`) });
    await toast.screenshot({ path: resolve(screenshots, `${label}-directory-toast.png`) });
    await copy.click();
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toContain('DIRECTORY_UNAVAILABLE');
    const copied = toast.getByRole('button', { name: 'Copied', exact: true, includeHidden: true });
    await expect(copied).toBeVisible();
    await expectReachable(copied);
    await page.screenshot({ path: resolve(screenshots, `${label}-directory-copied.png`) });
    await toast.screenshot({ path: resolve(screenshots, `${label}-directory-copied-toast.png`) });
    await retry.click();
    await expect(page.getByRole('status').filter({ hasText: 'Directory retries:' })).toHaveText('Directory retries: 1');
    await toast.getByRole('button', { name: 'Close', exact: true, includeHidden: true }).click();
    await expect(toast).toBeHidden();
  });
}

test('toast stack peeks, expands on hover and focus, and collapses after both leave', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await openFixture(page);
  await page.getByRole('button', { name: 'Show stack', exact: true }).click();
  await page.mouse.move(0, 0);
  await expectStackCollapsed(page);
  await page.screenshot({ path: resolve(screenshots, 'desktop-stack-collapsed.png') });
  const front = notification(page, 'Warning notification');
  await front.hover();
  await expectStackExpanded(page);
  await page.screenshot({ path: resolve(screenshots, 'desktop-stack-expanded.png') });
  await page.mouse.move(0, 0);
  await expectStackCollapsed(page);
  await page.keyboard.press('F6');
  await expect(page.getByRole('region', { name: 'Notifications', exact: true })).toBeFocused();
  await expectStackExpanded(page);
  await page.getByRole('button', { name: 'Focus outside notifications', exact: true }).focus();
  await expectStackCollapsed(page);
});
