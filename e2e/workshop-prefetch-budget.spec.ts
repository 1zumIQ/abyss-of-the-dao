import { expect, test, type APIResponse, type Page } from '@playwright/test';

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
    await expect(page.getByRole('heading', { name: /^(?:DaoYuan Workshop )?Public directory$/u })).toBeVisible();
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

  test('directory cards prefetch only on hover, focus or touch intent', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.mouse.move(1, 1);
    const requests = captureNavigationRscRequests(page);
    await page.goto('/workshop/');

    const cards = page.getByRole('region', { name: 'Public content' }).getByRole('article');
    await expect.poll(() => cards.count()).toBeGreaterThanOrEqual(3);
    const links = cards.getByRole('heading').getByRole('link');
    const targetPaths = await Promise.all([0, 1, 2].map(async (index) => {
      const href = await links.nth(index).getAttribute('href');
      if (!href) throw new Error('A directory card is missing its package link');
      return new URL(href, page.url()).pathname;
    }));
    const packageRequests = () => requests.filter(({ pathname }) =>
      pathname.startsWith('/workshop/packages/') || pathname.startsWith('/workshop/publishers/'));
    const targetRequests = (index: number) =>
      packageRequests().filter(({ pathname }) => pathname === targetPaths[index]).length;

    for (let step = 0; step < 6; step += 1) await page.mouse.wheel(0, 600);
    await page.waitForTimeout(1_500);
    expect(packageRequests()).toEqual([]);

    await links.nth(0).hover();
    await expect.poll(() => targetRequests(0)).toBe(1);
    await links.nth(1).focus();
    await expect.poll(() => targetRequests(1)).toBe(1);
    await links.nth(2).dispatchEvent('touchstart');
    await expect.poll(() => targetRequests(2)).toBe(1);
    expect(packageRequests()).toHaveLength(3);
  });

  test('public RSC responses revalidate and protected authoring is no-store', async ({ request }) => {
    const staticPage = await request.get('/workshop/configurations?_rsc', {
      headers: { RSC: '1' },
    });
    expect(staticPage.status()).toBe(200);
    expect(staticPage.headers()['cache-control']).toContain('max-age=0');
    expect(staticPage.headers()['cache-control']).toContain('must-revalidate');

    // Public package pages are cacheable; choose a real package from this environment.
    const directory = await request.get('/workshop/api/registry/packages');
    expect(directory.status()).toBe(200);
    const payload: unknown = await directory.json();
    const data: unknown = typeof payload === 'object' && payload !== null
      ? Reflect.get(payload, 'data') : undefined;
    const items: unknown = typeof data === 'object' && data !== null
      ? Reflect.get(data, 'items') : undefined;
    const first: unknown = Array.isArray(items) ? items[0] : undefined;
    const packageId: unknown = typeof first === 'object' && first !== null
      ? Reflect.get(first, 'packageId') : undefined;
    if (typeof packageId !== 'string' || packageId.length === 0) {
      throw new Error('The public directory has no package to test');
    }
    // Response Store admission is asynchronous; cold MISS responses are no-store.
    const packageResponses: APIResponse[] = [];
    await expect.poll(async () => {
      const response = await request.get(
        `/workshop/packages/${encodeURIComponent(packageId)}?_rsc`,
        { headers: { RSC: '1' } },
      );
      packageResponses.push(response);
      return response.headers()['x-vinext-cache'];
    }, { timeout: 10_000, message: 'Public package RSC must become a reusable cache HIT' }).toBe('HIT');

    // Check every sample outside the retrying assertion: a safe HIT must not hide
    // an unsafe earlier MISS or an unexpected response.
    for (const response of packageResponses) {
      expect(response.status()).toBe(200);
      const cacheStatus = response.headers()['x-vinext-cache'];
      const cacheControl = response.headers()['cache-control']?.split(',')
        .map(directive => directive.trim().toLowerCase()) ?? [];
      expect(['MISS', 'HIT']).toContain(cacheStatus);
      expect(cacheControl).toContain('must-revalidate');
      if (cacheStatus === 'MISS') {
        expect(cacheControl).toContain('no-store');
      } else {
        expect(cacheControl).toContain('private');
        expect(cacheControl).toContain('max-age=0');
        expect(cacheControl).not.toContain('no-store');
      }
    }

    const authoring = await request.get('/workshop/dashboard?_rsc', {
      headers: { RSC: '1' },
    });
    // Anonymous deployments can deny authoring while local fixtures allow it;
    // both the gated response and the page must remain outside CDN caches.
    expect([200, 401]).toContain(authoring.status());
    expect(authoring.headers()['cache-control']).toContain('no-store');
    expect(authoring.headers()['cdn-cache-control']).toBeUndefined();
    expect(authoring.headers()['cache-tag']).toBeUndefined();
  });
});
