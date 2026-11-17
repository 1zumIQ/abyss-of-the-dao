import { expect, test, type Locator, type Page } from '@playwright/test';

import { startSharedToastFixture } from './shared-toast/server';
import type { StaticReactSpa } from '@daoyuan/config/testing/browser-fixture';
import { tokenLength } from '@daoyuan/config/testing/browser-geometry';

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

function notification(page: Page, name: string, regionName = 'Notifications') {
  const viewport = page.getByRole('region', { name: regionName, exact: true });
  const options = { name, exact: true, includeHidden: true };
  return viewport.getByRole('dialog', options).or(viewport.getByRole('alertdialog', options));
}

test('existing toast content and actions follow language changes', async ({ page }) => {
  await openFixture(page);
  await page.getByRole('button', { name: 'Show directory failure', exact: true }).click();
  await expect(notification(page, 'Directory connection failed')).toBeVisible();
  await page.getByRole('button', { name: '中文', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Toast 预览' })).toBeVisible();
  const failed = notification(page, '目录连接失败', '通知');
  await expect(failed).toBeVisible();
  await expect(failed).toContainText('请检查网络连接后重试。安装调整已暂停。');
  await expect(failed.getByRole('button', { name: '复制报错', exact: true, includeHidden: true })).toBeVisible();
  await expect(failed.getByRole('button', { name: '关闭', exact: true, includeHidden: true })).toBeVisible();
  await failed.getByRole('button', { name: '重试公共目录', exact: true, includeHidden: true }).click();
  await expect(notification(page, '目录连接已恢复。', '通知')).toBeVisible();
  await page.getByRole('button', { name: 'English', exact: true }).click();
  const restored = notification(page, 'Directory connection restored.');
  await expect(restored).toBeVisible();
  await restored.getByRole('button', { name: 'Close', exact: true, includeHidden: true }).click();

  await page.getByRole('button', { name: 'Show notification dismissal', exact: true }).click();
  await page.getByRole('button', { name: '中文', exact: true }).click();
  const dismissed = notification(page, '已隐藏通知。', '通知');
  await expect(dismissed).toBeVisible();
  await dismissed.getByRole('button', { name: '撤销', exact: true, includeHidden: true }).click();
  await expect(notification(page, '已恢复通知。', '通知')).toBeVisible();
});

async function expectReachable(locator: Locator) {
  await expect(locator).toBeInViewport({ ratio: 1 });
  await locator.click({ trial: true });
}

for (const viewport of [{ width: 1438, height: 853 }, { width: 390, height: 568 }]) {
  test(`long notification remains readable and dismissible at ${viewport.width}px`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(`${fixture.origin}/?long-description`);
    await page.getByRole('button', { name: 'Show directory failure', exact: true }).click();
    const toast = notification(page, 'Directory connection failed');
    const close = toast.getByRole('button', { name: 'Close', exact: true, includeHidden: true });
    await expect(toast).toBeInViewport({ ratio: 1 });

    const lastEntry = toast.getByText('End of extension list.', { exact: true });
    const description = toast.getByText(/^Extension 1:.*End of extension list\.$/su);
    await description.focus();
    await page.keyboard.press('End');
    await expect(lastEntry).toBeInViewport({ ratio: 1 });
    await expectReachable(toast.getByRole('button', { name: 'Copy error', exact: true, includeHidden: true }));
    await page.setViewportSize({ width: viewport.width, height: 360 });
    await expect(toast).toBeInViewport({ ratio: 1 });
    await close.click();
    await expect(toast).toBeHidden();
  });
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
  test(`toast actions stay consistent and report completed interactions on ${label}`, async ({ page, context }) => {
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
    expect(copyBox!.height, `${label} toast actions share one control height`).toBe(retryBox!.height);
    if (label === 'mobile') {
      for (const box of [retryBox!, copyBox!]) {
        expect(Math.min(box.width, box.height), 'mobile toast actions use the mobile control height')
          .toBeGreaterThanOrEqual(await tokenLength(page, '--control-block-size-mobile') - 0.5);
      }
    }
    await copy.click();
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toContain('DIRECTORY_UNAVAILABLE');
    const copied = toast.getByRole('button', { name: /^Copied/u, includeHidden: true });
    await expect(copied).toBeVisible();
    await expectReachable(copied);
    await retry.click();
    const refreshed = notification(page, 'Directory connection restored.');
    await expect(refreshed).toBeVisible();
    await expect(toast).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Retry public directory', exact: true, includeHidden: true })).toHaveCount(0);
    await refreshed.getByRole('button', { name: 'Close', exact: true, includeHidden: true }).click();
    await expect(refreshed).toBeHidden();

    await page.getByRole('button', { name: 'Show notification dismissal', exact: true }).click();
    const dismissed = notification(page, 'Notification dismissed.');
    const undo = dismissed.getByRole('button', { name: 'Undo', exact: true, includeHidden: true });
    await expectReachable(undo);
    const undoBox = await undo.boundingBox();
    expect(undoBox!.height, `${label} undo shares the copy and retry control height`).toBe(copyBox!.height);
    await undo.click();
    await expect(notification(page, 'Notification restored.')).toBeVisible();
    await expect(dismissed).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Undo', exact: true, includeHidden: true })).toHaveCount(0);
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
      expect(Math.abs(Math.min(closeBox!.width, closeBox!.height) - await tokenLength(page, '--control-block-size-mobile')),
        'mobile toast close uses the mobile control height').toBeLessThanOrEqual(0.5);
    } else {
      expect(Math.max(closeBox!.width, closeBox!.height), 'desktop toast close stays smaller than a phone control')
        .toBeLessThan(await tokenLength(page, '--navigation-control-size-mobile'));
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

/** Tab from the focused toast region to a control, failing if focus leaves the region. */
async function tabWithinToasts(page: Page, region: Locator, control: Locator) {
  for (let index = 0; index < 4 && !(await control.evaluate((element) => element === document.activeElement)); index += 1) {
    await page.keyboard.press('Tab');
    expect(await region.evaluate((element) => element.contains(document.activeElement)), 'Tab stays in the toast region').toBe(true);
  }
}

test.describe('toasts above modal layers', () => {
  test('desktop dialog: Undo works by mouse and keyboard without dismissing the dialog', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await openFixture(page);
    await page.getByRole('button', { name: 'Open notification details', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Notification details', exact: true });
    await expect(dialog).toBeVisible();

    await dialog.getByRole('button', { name: 'Show notification dismissal', exact: true }).click();
    // Not aria-hidden by the modal: found without includeHidden.
    const region = page.getByRole('region', { name: 'Notifications', exact: true });
    const undo = region.getByRole('button', { name: 'Undo', exact: true });
    await expect(undo).toBeVisible();
    await undo.click();
    const restored = notification(page, 'Notification restored.');
    await expect(restored).toBeVisible();
    await expect(dialog, 'pressing a toast is not an outside press').toBeVisible();
    await restored.getByRole('button', { name: 'Close', exact: true }).click();
    await expect(restored).toHaveCount(0);

    await dialog.getByRole('button', { name: 'Show notification dismissal', exact: true }).click();
    await expect(undo).toBeVisible();
    await page.keyboard.press('F6');
    await expect(region).toBeFocused();
    await tabWithinToasts(page, region, undo);
    await expect(undo, 'the modal focus trap does not reclaim toast focus').toBeFocused();
    await page.keyboard.press('Enter');
    await expect(restored).toBeVisible();
    await expect(dialog).toBeVisible();

    await page.mouse.click(8, 8);
    await expect(dialog, 'an actual outside press still dismisses the dialog').toBeHidden();
  });

  test.describe('on touch', () => {
    test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

    test('mobile drawer: retry, copy and close toast controls respond to taps', async ({ page, context }) => {
      await context.grantPermissions(['clipboard-read', 'clipboard-write']);
      await openFixture(page);
      await page.getByRole('button', { name: 'Open filters', exact: true }).tap();
      const drawer = page.getByRole('dialog', { name: 'Filters', exact: true });
      await expect(drawer).toBeVisible();
      await drawer.getByRole('button', { name: 'Show directory failure', exact: true }).tap();

      // Not aria-hidden by the drawer: the live region is found without includeHidden.
      await expect(page.getByRole('region', { name: 'Notifications', exact: true })).toBeAttached();
      const failed = notification(page, 'Directory connection failed');
      await failed.getByRole('button', { name: 'Copy error', exact: true, includeHidden: true }).tap();
      await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toContain('DIRECTORY_UNAVAILABLE');
      await failed.getByRole('button', { name: 'Retry public directory', exact: true, includeHidden: true }).tap();
      const restored = notification(page, 'Directory connection restored.');
      await expect(restored).toBeVisible();
      await restored.getByRole('button', { name: 'Close', exact: true, includeHidden: true }).tap();
      await expect(restored).toBeHidden();
      await expect(drawer, 'tapping toasts keeps the drawer open').toBeVisible();
    });
  });
});
