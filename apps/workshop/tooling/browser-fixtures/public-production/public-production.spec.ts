import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';

import {
  expect,
  test,
  type Locator,
  type Page,
} from '@playwright/test';

const SCREENSHOT_DIRECTORY =
  '/tmp/daoyuan-workshop-public-production-screenshots';
const FIXTURE_PACKAGE_PATH =
  '/workshop/packages/'
  + 'mod%3Apub_v1_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.http_semantics';

function captureBrowserErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error' || message.type() === 'warning') {
      errors.push(`${message.type()}: ${message.text()}`);
    }
  });
  page.on('pageerror', (error) => {
    errors.push(`pageerror: ${error.message}`);
  });
  return errors;
}

async function expectHealthyViewport(page: Page): Promise<void> {
  await expect(page.locator('[data-nextjs-dialog-overlay]')).toHaveCount(0);
  await expect.poll(async () => page.evaluate(() => (
    document.documentElement.scrollWidth
      <= document.documentElement.clientWidth + 1
  ))).toBe(true);
}

async function saveScreenshot(page: Page, name: string): Promise<void> {
  await mkdir(SCREENSHOT_DIRECTORY, { recursive: true });
  await page.screenshot({
    animations: 'disabled',
    fullPage: false,
    path: join(SCREENSHOT_DIRECTORY, `${name}.png`),
  });
}

async function expectMinimumTouchTarget(
  locator: Locator,
): Promise<void> {
  const box = await locator.boundingBox();
  expect(box, 'Expected the touch target to be visible').not.toBeNull();
  expect(box?.width).toBeGreaterThanOrEqual(44);
  expect(box?.height).toBeGreaterThanOrEqual(44);
}

test('the client preview surface is responsive and keyboard operable', async ({
  page,
}, testInfo) => {
  test.skip(!testInfo.project.name.endsWith('-config'));
  const browserErrors = captureBrowserErrors(page);
  const response = await page.goto('/workshop/configurations');

  expect(response?.status()).toBe(200);
  await expect(page).toHaveTitle(/本地配置预览/u);
  await expect(
    page.getByRole('heading', { level: 1, name: '本地配置预览', exact: true }),
  ).toBeVisible();
  await expect(page.getByLabel('选择 JSON 文件', { exact: true }))
    .toHaveAttribute('type', 'file');
  await expectHealthyViewport(page);

  const expand = page.getByRole('button', { name: '展开', exact: true });
  await expect(expand).toHaveCount(1);
  await expand.focus();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  await expect(expand).toBeFocused();
  await expect.poll(async () => expand.evaluate((element) => (
    element.matches(':focus-visible')
  ))).toBe(true);
  await expand.click();
  await expect(
    page.getByRole('button', { name: '收起', exact: true }),
  ).toHaveAttribute('aria-expanded', 'true');

  if (testInfo.project.name.startsWith('mobile-')) {
    await expectMinimumTouchTarget(
      page.getByRole('button', {
        name: '打开筛选与设置菜单',
        exact: true,
      }),
    );
    await expectMinimumTouchTarget(
      page.locator('label').filter({ hasText: '选择 JSON 文件' }),
    );
    await expectMinimumTouchTarget(
      page.getByRole('button', { name: '收起', exact: true }),
    );
  }

  if (testInfo.project.name.includes('-a11y-')) {
    expect(await page.evaluate(() => (
      matchMedia('(forced-colors: active)').matches
    ))).toBe(true);
    expect(await page.evaluate(() => (
      matchMedia('(prefers-reduced-motion: reduce)').matches
    ))).toBe(true);
  }

  await saveScreenshot(page, testInfo.project.name);
  expect(browserErrors).toEqual([]);
});

test('the no-JavaScript public path filters and navigates with real HTTP pages', async ({
  page,
}, testInfo) => {
  test.skip(!testInfo.project.name.endsWith('-public-no-javascript'));
  const browserErrors = captureBrowserErrors(page);
  const response = await page.goto(
    '/workshop?query=HTTP%20semantics%20fixture&type=mod',
  );

  expect(response?.status()).toBe(200);
  await expect(page).toHaveTitle(/公开目录/u);
  await expect(
    page.getByRole('heading', { level: 1 }).filter({ hasText: '公开目录' }),
  ).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
  const progressiveEnhancementStatus = page.getByRole('status').filter({
    hasText: '当前目录内容可以浏览',
  });
  await expect(progressiveEnhancementStatus).toContainText(
    '启用 JavaScript 后可检查并调整本地方案。',
  );
  await expectHealthyViewport(page);

  const search = page.getByRole(
    'searchbox',
    { name: '搜索公开内容', exact: true },
  );
  const type = page.getByRole(
    'combobox',
    { name: '内容类型', exact: true },
  );
  const submit = page.getByRole('button', { name: '搜索', exact: true });
  await expect(search).toHaveValue('HTTP semantics fixture');
  await expect(type).toHaveValue('mod');
  await expect(submit).toBeVisible();
  if (testInfo.project.name.startsWith('mobile-')) {
    await expectMinimumTouchTarget(search);
    await expectMinimumTouchTarget(type);
    await expectMinimumTouchTarget(submit);
  }
  const filterNavigation = page.waitForNavigation({ waitUntil: 'load' });
  await submit.click();
  expect((await filterNavigation)?.status()).toBe(200);
  await expect(search).toHaveValue('HTTP semantics fixture');
  await expect(type).toHaveValue('mod');

  const packageLink = page.getByRole(
    'link',
    { name: 'HTTP semantics fixture', exact: true },
  );
  await expect(packageLink).toHaveCount(1);
  await Promise.all([
    page.waitForURL(FIXTURE_PACKAGE_PATH),
    packageLink.click(),
  ]);

  await expect(page).toHaveURL(FIXTURE_PACKAGE_PATH);
  await expect(
    page.getByRole('heading', { level: 1 })
      .filter({ hasText: 'HTTP semantics fixture' }),
  ).toBeVisible();
  await expectHealthyViewport(page);
  await saveScreenshot(page, testInfo.project.name);
  expect(browserErrors).toEqual([]);
});
