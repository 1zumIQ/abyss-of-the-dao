import { mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

import {
  expect,
  test,
  type Locator,
  type Page,
} from '@playwright/test';

import {
  decodePublicRouteRegistryFixture,
} from '../../http/public-route-registry-fixture-file';
import {
  PUBLIC_PRODUCTION_FIXTURE_PATH_VARIABLE,
} from './fixture-contract';

const SCREENSHOT_DIRECTORY =
  '/tmp/daoyuan-workshop-public-production-screenshots';
const FIXTURE_PACKAGE_ID =
  'mod:pub_v1_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.http_semantics';
const FIXTURE_PACKAGE_PATH = `/workshop/packages/${encodeURIComponent(
  FIXTURE_PACKAGE_ID,
)}`;
const SESSION_PATHNAMES = [
  '/api/auth/session',
  '/workshop/api/auth/session',
] as const;

function captureBrowserErrors(
  page: Page,
  expectedMissingSessionOrigin?: string,
): string[] {
  const errors: string[] = [];
  page.on('console', (message) => {
    const locationUrl = message.location().url;
    const expectedResponseFailure = message.type() === 'error'
      && message.text().startsWith('Failed to load resource:')
      && expectedMissingSessionOrigin !== undefined
      && locationUrl.startsWith(expectedMissingSessionOrigin)
      && new URL(locationUrl).pathname === SESSION_PATHNAMES[0];
    if (
      (message.type() === 'error' || message.type() === 'warning')
      && !expectedResponseFailure
    ) {
      errors.push(`${message.type()}: ${message.text()}`);
    }
  });
  page.on('pageerror', (error) => {
    errors.push(`pageerror: ${error.message}`);
  });
  return errors;
}

async function routeFixtureRegistryIndex(
  page: Page,
  origin: string,
): Promise<void> {
  const fixturePath = process.env[PUBLIC_PRODUCTION_FIXTURE_PATH_VARIABLE];
  if (!fixturePath) {
    throw new Error('Public production Registry fixture is unavailable');
  }
  const fixture = decodePublicRouteRegistryFixture(
    await readFile(fixturePath, 'utf8'),
  );
  const indexUrl = new URL(
    fixture.indexPathname.slice(1),
    fixture.contentBaseUrl,
  ).toString();
  await page.route(indexUrl, (route) => route.fulfill({
    body: Buffer.from(fixture.indexBytes),
    headers: {
      'access-control-allow-origin': origin,
      'cache-control': 'public, max-age=31536000, immutable',
      'content-type': 'application/json',
      etag: '"public-production-index"',
    },
    status: 200,
  }));
}

async function routeEmptyDownloadCounts(page: Page): Promise<void> {
  await page.route('**/workshop/api/registry/downloads/counts?*', (route) => (
    route.fulfill({
      body: JSON.stringify({
        schemaVersion: 1,
        data: {
          asOf: '2026-07-27T00:00:00.000Z',
          items: [],
        },
      }),
      contentType: 'application/json',
      status: 200,
    })
  ));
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

async function expectVirtualRowsSeparated(page: Page): Promise<void> {
  const { expectedGap, rows } = await page
    .locator('.c-pub-virtual-grid__row')
    .evaluateAll(
      (elements) => {
        const firstRow = elements[0];
        const gapElement = firstRow?.querySelector(
          '.c-pub-virtual-grid__row-grid',
        ) ?? firstRow;
        return {
          expectedGap: gapElement
            ? Number.parseFloat(getComputedStyle(gapElement).rowGap)
            : Number.NaN,
          rows: elements.map((row) => {
            const bounds = row.getBoundingClientRect();
            return {
              bottom: bounds.bottom,
              index: Number(row.getAttribute('data-index')),
              top: bounds.top,
            };
          }).sort((left, right) => left.index - right.index),
        };
      },
    );

  expect(Number.isFinite(expectedGap)).toBe(true);
  expect(rows.length).toBeGreaterThan(1);
  rows.slice(1).forEach((row, index) => {
    const gap = row.top - rows[index].bottom;
    expect(
      gap,
      `Unexpected gap between virtual directory rows ${rows[index].index} and ${row.index}`,
    ).toBeGreaterThanOrEqual(expectedGap - 1);
    expect(gap).toBeLessThanOrEqual(expectedGap + 1);
  });
}

async function expectCompactDesktopPackageHero(page: Page): Promise<void> {
  const title = page.getByRole('heading', {
    level: 1,
    name: /HTTP semantics fixture/u,
  });
  const registryStatus = page.getByRole('status').filter({
    hasText: '当前目录内容可以浏览',
  });
  const backNavigation = page.getByRole('navigation', { name: '返回' });
  const hero = page.locator('header').filter({ has: title });
  const packageId = page.getByText(
    `作品编号：${FIXTURE_PACKAGE_ID}`,
    { exact: true },
  );
  const size = page.getByText(/^体积/u);
  const downloadCount = page.getByLabel(/下载量/u);
  const actions = page.getByRole('group', { name: '此版本的安装方案' });
  const actionStatus = page.getByRole('status').filter({
    hasText: /未安装/u,
  });
  const contentComposition = page.getByRole('navigation', {
    name: '内容构成',
  });
  const releaseContent = page.getByRole('status', {
    name: '正在读取版本内容',
  });

  await expect(registryStatus).toBeVisible();
  await expect(backNavigation).toBeVisible();
  await expect(hero).toBeVisible();
  await expect(title).toBeVisible();
  await expect(packageId).toBeVisible();
  await expect(size).toBeVisible();
  await expect(downloadCount).toBeVisible();
  await expect(actions).toBeVisible();
  await expect(actionStatus).toBeVisible();
  await expect(contentComposition).toBeVisible();
  await expect(releaseContent).toBeVisible();

  const [heroBox, titleBox, actionsBox, contentCompositionBox, releaseContentBox] =
    await Promise.all([
      hero.boundingBox(),
      title.boundingBox(),
      actions.boundingBox(),
      contentComposition.boundingBox(),
      releaseContent.boundingBox(),
    ]);
  expect(heroBox).not.toBeNull();
  expect(titleBox).not.toBeNull();
  expect(actionsBox).not.toBeNull();
  expect(contentCompositionBox).not.toBeNull();
  expect(releaseContentBox).not.toBeNull();

  const overlaps = (
    first: NonNullable<typeof titleBox>,
    second: NonNullable<typeof titleBox>,
  ) => (
    first.x < second.x + second.width
    && first.x + first.width > second.x
    && first.y < second.y + second.height
    && first.y + first.height > second.y
  );
  expect(overlaps(titleBox!, actionsBox!)).toBe(false);
  expect(contentCompositionBox!.y).toBeGreaterThanOrEqual(
    heroBox!.y + heroBox!.height,
  );
  expect(releaseContentBox!.y).toBeGreaterThanOrEqual(
    contentCompositionBox!.y + contentCompositionBox!.height,
  );
}

test('the client preview surface is responsive and keyboard operable', async ({
  page,
}, testInfo) => {
  test.skip(!testInfo.project.name.endsWith('-config'));
  const baseURL = testInfo.project.use.baseURL;
  if (typeof baseURL !== 'string') {
    throw new TypeError('Public production base URL is unavailable');
  }
  const origin = new URL(baseURL).origin;
  const browserErrors = captureBrowserErrors(page, origin);
  await routeFixtureRegistryIndex(page, origin);
  const sessionResponses = Promise.all(SESSION_PATHNAMES.map(
    (pathname) => page.waitForResponse((response) => {
      const url = new URL(response.url());
      return url.origin === origin && url.pathname === pathname;
    }),
  ));
  const response = await page.goto('/workshop/configurations');

  expect(response?.status()).toBe(200);
  expect((await sessionResponses).map((sessionResponse) => (
    sessionResponse.status()
  ))).toEqual([404, 200]);
  await expect(page).toHaveTitle(/配置/u);
  await expectHealthyViewport(page);
  const configurationHeading = page.getByRole('heading', {
    level: 1,
    name: /配置/u,
  });
  await expect(configurationHeading).toHaveCount(1);
  await expect(configurationHeading).toBeVisible();

  // 抽屉打开后页面其余部分对无障碍树 inert(模态语义),移动端初始表面
  // 的触控目标需在开抽屉前检查。
  if (testInfo.project.name.startsWith('mobile-')) {
    const fileAction = page.getByRole('button', {
      name: '选择 JSON 文件',
      exact: true,
    });
    await expect(fileAction).toHaveCount(1);
    await expect(fileAction).toBeVisible();
    await expectMinimumTouchTarget(
      page.getByRole('button', {
        name: '打开筛选与设置菜单',
        exact: true,
      }),
    );
  } else {
    await expect(page.getByText('选择 JSON 文件', { exact: true }))
      .toBeVisible();
  }

  // 「检查与调整」已收拢为底部抽屉:诊断卡与其展开/收起切换位于抽屉内。
  await page.getByRole('button', { name: '打开检查与调整', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: '检查与调整' }),
  ).toBeVisible();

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
  const collapse = page.getByRole('button', { name: '收起', exact: true });
  await expect(collapse).toHaveAttribute('aria-expanded', 'true');

  if (testInfo.project.name.startsWith('mobile-')) {
    await expectMinimumTouchTarget(collapse);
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

test('the mobile directory keeps variable-height virtual rows separated while scrolling', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'mobile-320-config');
  const baseURL = testInfo.project.use.baseURL;
  if (typeof baseURL !== 'string') {
    throw new TypeError('Public production base URL is unavailable');
  }
  const origin = new URL(baseURL).origin;
  const browserErrors = captureBrowserErrors(page, origin);
  await routeFixtureRegistryIndex(page, origin);
  await routeEmptyDownloadCounts(page);

  const response = await page.goto('/workshop');

  expect(response?.status()).toBe(200);
  await expect(page).toHaveTitle(/公开目录/u);
  await expect(page.getByText('13 项', { exact: true })).toBeVisible();
  await expect(page.locator('.c-pub-virtual-grid')).toBeVisible();
  await expectHealthyViewport(page);
  await expectVirtualRowsSeparated(page);

  for (let sample = 0; sample < 8; sample += 1) {
    await page.mouse.wheel(0, 200);
    await page.waitForTimeout(100);
    await expectVirtualRowsSeparated(page);
  }
  await expect.poll(() => page.evaluate(() => window.scrollY))
    .toBeGreaterThan(900);
  await saveScreenshot(page, 'mobile-320-variable-height-directory');
  expect(browserErrors).toEqual([]);
});

test('the no-JavaScript public path defers directory filters to client state and navigates with real HTTP pages', async ({
  page,
}, testInfo) => {
  test.skip(!testInfo.project.name.endsWith('-public-no-javascript'));
  const browserErrors = captureBrowserErrors(page);
  const response = await page.goto(
    '/workshop?query=HTTP%20semantics%20fixture&type=mod',
  );

  expect(response?.status()).toBe(200);
  await expect(page).toHaveTitle(/公开目录/u);
  // 目录筛选/搜索在客户端 URL 状态(nuqs)中解析;无 JS 时服务端只渲染
  // 检查态,目录内容由客户端在启用 JavaScript 后接管。
  await expect(
    page.getByRole('status').filter({ hasText: '正在查找公开内容' }),
  ).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expectHealthyViewport(page);

  // 无 JS 的公开导航仍走真实 HTTP 页面:包详情页由服务端渲染。
  if (testInfo.project.name === 'desktop-public-no-javascript') {
    await page.setViewportSize({ width: 1_030, height: 1_078 });
  }
  await page.goto(FIXTURE_PACKAGE_PATH);
  await expect(page).toHaveURL(FIXTURE_PACKAGE_PATH);
  await expect(
    page.getByRole('heading', { level: 1 })
      .filter({ hasText: 'HTTP semantics fixture' }),
  ).toBeVisible();
  await expectHealthyViewport(page);
  if (testInfo.project.name === 'desktop-public-no-javascript') {
    await expectCompactDesktopPackageHero(page);
  }
  await saveScreenshot(page, testInfo.project.name);
  expect(browserErrors).toEqual([]);
});
