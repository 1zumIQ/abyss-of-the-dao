import { expect, test, type Page } from '@playwright/test';

type RscRequest = {
  pathname: string;
  mountedSlots: string | null;
  prefetch: string | null;
  segmentPrefetch: string | null;
};

const productionBudgetEnabled = process.env.DAOYUAN_PREFETCH_BUDGET_E2E === 'true';

function captureNavigationRscRequests(page: Page): RscRequest[] {
  const requests: RscRequest[] = [];
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (!url.searchParams.has('_rsc')) return;
    // Content cards retain Next's default prefetch; this budget owns shell/dock navigation.
    if (url.pathname.startsWith('/workshop/packages/') || url.pathname.startsWith('/workshop/publishers/')) return;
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

test.describe('production Workshop navigation prefetch budget', () => {
  test.skip(!productionBudgetEnabled, 'requires a production Workshop artifact');

  test('mobile intent prefetches the target route and the click reuses it', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.mouse.move(8, 100);
    const requests = captureNavigationRscRequests(page);

    await page.goto('/workshop/');
    await expect(page.getByRole('heading', { name: "Public directory" })).toBeVisible();
    await expect(page.getByRole('button', {
      name: /^Notifications/u, includeHidden: true,
    })).toBeEnabled();
    // Observe the hydrated navigation without intent before testing hover.
    await page.waitForTimeout(1_500);

    expect(requests).toEqual([]);

    const tabBar = page.getByRole('navigation', { name: 'DaoYuan Workshop tab navigation' });
    const target = tabBar.getByRole('link', { name: "Local configuration" });
    const fullTargetResponse = page.waitForResponse((response) => {
      const url = new URL(response.url());
      const headers = response.request().headers();
      return url.pathname === '/workshop/configurations'
        && url.searchParams.has('_rsc')
        && headers['next-router-prefetch'] === undefined;
    });
    await target.hover();
    const response = await fullTargetResponse;
    expect(response.status()).toBe(200);
    expect(await response.finished()).toBeNull();

    // Intent prefetch targets only /workshop/configurations. Non-inlined builds
    // fetch its loading shell before full RSC; other navigation targets stay idle.
    expect(requests.filter(
      ({ pathname }) => pathname !== '/workshop/configurations',
    )).toEqual([]);
    expect(requests.filter(
      ({ pathname, prefetch }) => pathname === '/workshop/configurations' && prefetch === null,
    )).toHaveLength(1);

    await target.click();
    await expect(page).toHaveURL(/\/workshop\/configurations$/u);
    await expect(
      page.getByRole('region', { name: 'Configuration', exact: true }),
    ).toBeVisible();

    // Clicking reuses the full RSC completed on hover without another full request.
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
    const requests = captureNavigationRscRequests(page);

    await page.goto('/workshop/');
    const dock = page.getByRole('region', { name: "Preview" });
    const target = dock.getByRole('link', { name: "View full preview" });
    await expect(target).toBeVisible();
    await expect(page.getByRole('button', { name: /^Notifications/u })).toBeEnabled();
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
    const response = await fullTargetResponse;
    expect(response.status()).toBe(200);
    expect(await response.finished()).toBeNull();

    expect(requests.filter(
      ({ pathname }) => pathname !== '/workshop/configurations',
    )).toEqual([]);
    expect(requests.filter(
      ({ pathname, prefetch }) => pathname === '/workshop/configurations' && prefetch === null,
    )).toHaveLength(1);
  });

  test('access Proxy keeps public and authoring RSC responses no-store', async ({ request }) => {
    const staticPage = await request.get('/workshop/configurations?_rsc', {
      headers: { RSC: '1' },
    });
    expect(staticPage.status()).toBe(200);
    expect(staticPage.headers()['cache-control']).toContain('no-store');
    expect(staticPage.headers()['cdn-cache-control']).toBeUndefined();
    expect(staticPage.headers()['cache-tag']).toBeUndefined();

    // A route's finite revalidate does not bypass the access Proxy veto.
    const packagePage = await request.get(
      '/workshop/packages/dlc%3Adaoyuan.core?_rsc',
      { headers: { RSC: '1' } },
    );
    expect(packagePage.status()).toBe(200);
    expect(packagePage.headers()['cache-control']).toContain('no-store');
    expect(packagePage.headers()['cdn-cache-control']).toBeUndefined();
    expect(packagePage.headers()['cache-tag']).toBeUndefined();

    const authoring = await request.get('/workshop/dashboard?_rsc', {
      headers: { RSC: '1' },
    });
    expect(authoring.status()).toBe(200);
    expect(authoring.headers()['cache-control']).toContain('no-store');
    expect(authoring.headers()['cdn-cache-control']).toBeUndefined();
    expect(authoring.headers()['cache-tag']).toBeUndefined();
  });
});
