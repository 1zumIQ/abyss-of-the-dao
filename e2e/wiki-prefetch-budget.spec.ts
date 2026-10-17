import { expect, test, type Page } from '@playwright/test';

import { getPreviousBeijingWeekId } from '@daoyuan/catalog/applause/domain/periods';

type RscRequest = {
  pathname: string;
  interceptionContext: string | null;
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
      interceptionContext: headers['x-vinext-interception-context'] ?? null,
      mountedSlots: headers['x-vinext-mounted-slots'] ?? null,
      prefetch: headers['next-router-prefetch'] ?? null,
      segmentPrefetch: headers['next-router-segment-prefetch'] ?? null,
    });
  });
  return requests;
}

function captureDocumentRequests(page: Page): string[] {
  const requests: string[] = [];
  page.on('request', (request) => {
    if (request.resourceType() === 'document') {
      requests.push(new URL(request.url()).pathname);
    }
  });
  return requests;
}

test.describe('production Wiki prefetch budget', () => {
  test.skip(!productionBudgetEnabled, 'requires a production Wiki artifact');

  test('mobile intent prefetches one complete target without reviving the previous route', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.mouse.move(8, 100);
    const requests = captureRscRequests(page);

    await page.goto('/v53/lore');
    await expect(page.getByRole('main', { name: "Lore" })).toBeVisible();
    await expect(page.getByRole('button', {
      name: /^Notifications(?:, \d+ unread)?$/u, includeHidden: true,
    })).toBeEnabled();
    // Observe the hydrated shell before exercising intent prefetch.
    await page.waitForTimeout(1_500);

    expect(requests).toEqual([]);

    const tabBar = page.getByRole('navigation', { name: 'Daoyuan Wiki mobile navigation' });
    await tabBar.getByRole('link', { name: 'Changelog' }).tap();
    await expect(page).toHaveURL('/changelog');
    await expect(page.getByRole('main', { name: "Changelog" })).toBeVisible();
    await page.waitForTimeout(500);
    requests.splice(0);

    const target = tabBar.getByRole('link', { name: 'Fortunes' });
    const targetPath = await target.getAttribute('href');
    expect(targetPath).toMatch(/^\/v\d+\/fortunes$/u);
    const targetResponse = page.waitForResponse((response) => {
      const url = new URL(response.url());
      return url.pathname === targetPath && url.searchParams.has('_rsc');
    });
    await target.hover();
    const response = await targetResponse;
    expect(response.status()).toBe(200);
    expect(await response.finished()).toBeNull();

    expect(requests).toEqual([
      expect.objectContaining({
        pathname: targetPath,
        prefetch: null,
        segmentPrefetch: null,
      }),
    ]);

    await target.click();
    await expect(page).toHaveURL(targetPath!);
    await expect(page.getByRole('main', { name: 'Fortune library' })).toBeVisible();

    expect(requests.filter(({ pathname }) => pathname === targetPath)).toHaveLength(1);
    expect(requests.filter(({ pathname }) => pathname === '/changelog')).toEqual([]);
    expect(new Set(requests.map(({ pathname }) => pathname))).toEqual(
      new Set([targetPath]),
    );
  });

  test('rankings stay idle and Gallery links to the concrete latest week', async ({ page }) => {
    await page.setViewportSize({ width: 1_280, height: 720 });
    await page.mouse.move(8, 700);
    const requests = captureRscRequests(page);
    const latestWeekId = getPreviousBeijingWeekId(new Date());

    await page.goto(`/applause/rankings/weekly/${latestWeekId}`);
    await expect(page.getByRole('heading', { name: "Rankings" })).toBeVisible();
    // Rankings registers this mobile back link from an effect, including on desktop.
    await expect(page.getByRole('banner', { includeHidden: true })
      .getByRole('link', { includeHidden: true }).and(page.locator('a[href^="/v"]'))).toBeAttached();
    await page.waitForTimeout(1_500);

    expect(requests).toEqual([]);

    await page.goto('/v53');
    await expect(page.getByRole('heading', { name: "Daoyuan character catalog" })).toBeVisible();
    await expect(page.getByRole('link', { name: "Rankings" })).toHaveAttribute(
      'href',
      `/applause/rankings/weekly/${latestWeekId}`,
    );
  });

  test('lore directory navigation reuses the shell with one request', async ({ page }) => {
    await page.setViewportSize({ width: 1_280, height: 800 });
    await page.mouse.move(8, 780);
    const rscRequests = captureRscRequests(page);
    const documentRequests = captureDocumentRequests(page);

    await page.goto('/v53/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/102-%E5%8C%96%E7%A5%9E%E6%9C%9F?q=%E6%9C%9F');
    await expect(page.getByRole('heading', { name: '化神期' })).toBeVisible();
    await expect(page.getByRole('button', { name: /^Notifications(?:, \d+ unread)?$/u })).toBeEnabled();
    await page.waitForTimeout(1_500);

    expect(rscRequests).toEqual([]);
    documentRequests.splice(0);

    const directory = page.getByRole('navigation', { name: "Lore directory" });
    const target = directory.getByRole('link', { name: '炼虚期' });
    await target.hover();
    await page.waitForTimeout(300);
    expect(rscRequests).toEqual([]);

    const targetResponse = page.waitForResponse((response) => {
      const url = new URL(response.url());
      return url.pathname.endsWith('/103-%E7%82%BC%E8%99%9A%E6%9C%9F')
        && url.searchParams.has('_rsc');
    });

    await target.click();
    const response = await targetResponse;
    expect(response.status()).toBe(200);
    expect(response.headers()['cache-control']).toMatch(/private|no-store/u);
    expect(response.headers()['cdn-cache-control']).toBeUndefined();
    expect(response.headers()['cache-tag']).toBeUndefined();
    expect(rscRequests).toEqual([
      expect.objectContaining({
        pathname: '/v53/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/103-%E7%82%BC%E8%99%9A%E6%9C%9F',
        interceptionContext: null,
        mountedSlots: null,
        prefetch: null,
        segmentPrefetch: null,
      }),
    ]);

    await expect(page).toHaveURL(/\/103-%E7%82%BC%E8%99%9A%E6%9C%9F\?q=%E6%9C%9F$/u);
    await expect(page.getByRole('heading', { name: '炼虚期' })).toBeVisible();
    expect(documentRequests).toEqual([]);
    expect(rscRequests).toHaveLength(1);
  });

  test('canonical and mounted RSC retain separate cache policy', async ({ request }) => {
    const readCanonical = () => request.get('/v53/lore?_rsc=budget-canonical', { headers: { RSC: '1' } });
    await readCanonical();
    await expect.poll(async () => (await readCanonical()).headers()['x-vinext-cache']).toBe('HIT');
    const canonical = await readCanonical();
    expect(canonical.status()).toBe(200);
    expect(canonical.headers()['cache-control']).toContain('max-age=0');
    expect(canonical.headers()['cdn-cache-control']).toBeUndefined();
    expect(canonical.headers()['cloudflare-cdn-cache-control']).toBeUndefined();
    expect(canonical.headers()['cache-tag']).toBeUndefined();

    const mounted = await request.get('/v53/lore?_rsc=budget-mounted', {
      headers: {
        RSC: '1',
        'x-vinext-mounted-slots': 'slot:modal:/',
      },
    });
    expect(mounted.status()).toBe(200);
    expect(mounted.headers()['cache-control']).toContain('no-store');
    expect(mounted.headers()['cdn-cache-control']).toBeUndefined();
    expect(mounted.headers()['cache-tag']).toBeUndefined();
  });
});
