import { expect, test, type Page } from '@playwright/test';

type RscRequest = {
  pathname: string;
  mountedSlots: string | null;
  prefetch: string | null;
  segmentPrefetch: string | null;
};

const productionBudgetEnabled = process.env.DAOYUAN_PREFETCH_BUDGET_E2E === 'true';

function captureRscRequests(page: Page): RscRequest[] {
  const requests: RscRequest[] = [];
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (!url.searchParams.has('_rsc')) return;
    const headers = request.headers();
    requests.push({
      pathname: url.pathname,
      mountedSlots: headers['x-vinext-mounted-slots'] ?? null,
      prefetch: headers['next-router-prefetch'] ?? null,
      segmentPrefetch: headers['next-router-segment-prefetch'] ?? null,
    });
  });
  return requests;
}

test.describe('production Workshop prefetch budget', () => {
  test.skip(!productionBudgetEnabled, 'requires a production Workshop artifact');

  test('mobile intent prefetches the target route and the click reuses it', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.mouse.move(8, 100);
    const requests = captureRscRequests(page);

    await page.goto('/workshop/');
    await expect(page.getByRole('heading', { name: '公开目录' })).toBeVisible();
    await page.waitForTimeout(1_500);

    expect(requests).toEqual([]);

    const tabBar = page.getByRole('navigation', { name: 'Workshop 标签导航' });
    const target = tabBar.getByRole('link', { name: '本地配置' });
    const fullTargetResponse = page.waitForResponse((response) => {
      const url = new URL(response.url());
      const headers = response.request().headers();
      return url.pathname === '/workshop/configurations'
        && url.searchParams.has('_rsc')
        && headers['next-router-prefetch'] === undefined;
    });
    await target.hover();
    expect((await fullTargetResponse).status()).toBe(200);
    await page.waitForTimeout(500);

    // 意图预取只扇出到目标路由（无内联构建会先取 loading shell 再取完整 RSC，
    // 两者都只针对 /workshop/configurations），其他导航目标保持静默。
    expect(requests.filter(
      ({ pathname }) => pathname !== '/workshop/configurations',
    )).toEqual([]);
    expect(requests.filter(
      ({ pathname, prefetch }) => pathname === '/workshop/configurations' && prefetch === null,
    )).toHaveLength(1);

    await target.click();
    await expect(page).toHaveURL(/\/workshop\/configurations$/u);
    await expect(
      page.getByRole('heading', { name: '本地配置预览', exact: true }),
    ).toBeVisible();
    await page.waitForTimeout(500);

    // 点击复用 hover 时完成的完整 RSC，不产生第二次完整请求。
    expect(requests.filter(
      ({ pathname, prefetch }) => pathname === '/workshop/configurations' && prefetch === null,
    )).toHaveLength(1);
    expect(new Set(requests.map(({ pathname }) => pathname))).toEqual(
      new Set(['/workshop/configurations']),
    );
  });

  test('desktop preview dock stays idle until full-preview intent', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.mouse.move(8, 100);
    const requests = captureRscRequests(page);

    await page.goto('/workshop/');
    const dock = page.getByRole('region', { name: '预览' });
    const target = dock.getByRole('link', { name: '查看完整预览' });
    await expect(target).toBeVisible();
    await page.waitForTimeout(1_500);

    expect(requests).toEqual([]);

    const fullTargetResponse = page.waitForResponse((response) => {
      const url = new URL(response.url());
      const headers = response.request().headers();
      return url.pathname === '/workshop/configurations'
        && url.searchParams.has('_rsc')
        && headers['next-router-prefetch'] === undefined;
    });
    await target.hover();
    expect((await fullTargetResponse).status()).toBe(200);
    await page.waitForTimeout(500);

    expect(requests.filter(
      ({ pathname }) => pathname !== '/workshop/configurations',
    )).toEqual([]);
    expect(requests.filter(
      ({ pathname, prefetch }) => pathname === '/workshop/configurations' && prefetch === null,
    )).toHaveLength(1);
  });

  test('canonical public RSC is cacheable while authoring RSC stays no-store', async ({ request }) => {
    const staticPage = await request.get('/workshop/configurations?_rsc', {
      headers: { RSC: '1' },
    });
    expect(staticPage.status()).toBe(200);
    expect(staticPage.headers()['cache-control']).toContain('max-age=0');
    expect(staticPage.headers()['cdn-cache-control']).toContain('max-age=31536000');
    expect(staticPage.headers()['cache-tag']).toBeTruthy();

    // On-demand ISR for a Registry-backed dynamic segment (Vercel prerenders
    // fixed-route ISR, so only dynamic segments carry a finite revalidate).
    const packagePage = await request.get(
      '/workshop/packages/dlc%3Adaoyuan.core?_rsc',
      { headers: { RSC: '1' } },
    );
    expect(packagePage.status()).toBe(200);
    expect(packagePage.headers()['cache-control']).toContain('max-age=0');
    expect(packagePage.headers()['cdn-cache-control']).toContain('max-age=300');
    expect(packagePage.headers()['cache-tag']).toBeTruthy();

    const authoring = await request.get('/workshop/dashboard?_rsc', {
      headers: { RSC: '1' },
    });
    expect(authoring.status()).toBe(200);
    expect(authoring.headers()['cache-control']).toContain('no-store');
    expect(authoring.headers()['cdn-cache-control']).toBeUndefined();
    expect(authoring.headers()['cache-tag']).toBeUndefined();
  });
});
