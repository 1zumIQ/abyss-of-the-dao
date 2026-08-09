import { expect, test, type Page } from '@playwright/test';

import { getPreviousBeijingWeekId } from '@daoyuan/catalog/applause/domain/periods';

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

test.describe('production Wiki prefetch budget', () => {
  test.skip(!productionBudgetEnabled, 'requires a production Wiki artifact');

  test('mobile intent prefetches one complete target without reviving the previous route', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.mouse.move(8, 100);
    const requests = captureRscRequests(page);

    await page.goto('/v53/lore');
    await expect(page.getByRole('main', { name: '设定集' })).toBeVisible();
    await page.waitForTimeout(1_500);

    expect(requests).toEqual([]);

    const tabBar = page.getByRole('navigation', { name: 'Wiki 移动端标签导航' });
    await tabBar.getByRole('link', { name: '变更' }).click();
    await expect(page).toHaveURL('/changelog');
    await expect(page.getByRole('main', { name: '更新日志' })).toBeVisible();
    await page.waitForTimeout(500);
    requests.splice(0);

    const target = tabBar.getByRole('link', { name: '气运' });
    const targetResponse = page.waitForResponse((response) => {
      const url = new URL(response.url());
      return url.pathname === '/v53/fortunes' && url.searchParams.has('_rsc');
    });
    await target.hover();
    expect((await targetResponse).status()).toBe(200);

    expect(requests).toEqual([
      expect.objectContaining({
        pathname: '/v53/fortunes',
        prefetch: null,
        segmentPrefetch: null,
      }),
    ]);

    await target.click();
    await expect(page).toHaveURL('/v53/fortunes');
    await expect(page.getByRole('main', { name: '气运库' })).toBeVisible();
    await page.waitForTimeout(500);

    expect(requests.filter(({ pathname }) => pathname === '/v53/fortunes')).toHaveLength(1);
    expect(requests.filter(({ pathname }) => pathname === '/changelog')).toEqual([]);
    expect(new Set(requests.map(({ pathname }) => pathname))).toEqual(
      new Set(['/v53/fortunes']),
    );
  });

  test('rankings stay idle and Gallery links to the concrete latest week', async ({ page }) => {
    await page.setViewportSize({ width: 1_280, height: 720 });
    await page.mouse.move(8, 700);
    const requests = captureRscRequests(page);
    const latestWeekId = getPreviousBeijingWeekId(new Date());

    await page.goto(`/applause/rankings/weekly/${latestWeekId}`);
    await expect(page.getByRole('heading', { name: '排行榜' })).toBeVisible();
    await page.waitForTimeout(1_500);

    expect(requests).toEqual([]);

    await page.goto('/v53');
    await expect(page.getByRole('heading', { name: '《道渊》人物小全' })).toBeVisible();
    await expect(page.getByRole('link', { name: '排行榜' })).toHaveAttribute(
      'href',
      `/applause/rankings/weekly/${latestWeekId}`,
    );
  });

  test('canonical and mounted RSC retain separate cache policy', async ({ request }) => {
    const canonical = await request.get('/v53/lore?_rsc=budget-canonical', {
      headers: { RSC: '1' },
    });
    expect(canonical.status()).toBe(200);
    expect(canonical.headers()['cache-control']).toContain('max-age=0');
    expect(canonical.headers()['cdn-cache-control']).toContain('max-age=31536000');
    expect(canonical.headers()['cache-tag']).toBeTruthy();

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
