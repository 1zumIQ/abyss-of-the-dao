import { expect, test, type Page } from '@playwright/test';

import { getPreviousBeijingWeekId } from '@daoyuan/catalog/applause/domain/periods';

type RscRequest = {
  pathname: string;
  mountedSlots: string | null;
};

const productionBudgetEnabled = process.env.DAOYUAN_PREFETCH_BUDGET_E2E === 'true';

function captureRscRequests(page: Page): RscRequest[] {
  const requests: RscRequest[] = [];
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (!url.searchParams.has('_rsc')) return;
    requests.push({
      pathname: url.pathname,
      mountedSlots: request.headers()['x-vinext-mounted-slots'] ?? null,
    });
  });
  return requests;
}

test.describe('production Wiki prefetch budget', () => {
  test.skip(!productionBudgetEnabled, 'requires a production Wiki artifact');

  test('idle navigation is silent and intent permits only its target', async ({ page }) => {
    await page.setViewportSize({ width: 1_280, height: 720 });
    await page.mouse.move(8, 700);
    const requests = captureRscRequests(page);

    await page.goto('/v53/lore');
    await expect(page.getByRole('heading', { name: '设定集' })).toBeVisible();
    await page.waitForTimeout(1_500);

    expect(requests).toEqual([]);

    const target = page.getByRole('navigation', { name: 'Main' })
      .getByRole('link', { name: '气运库' });
    await target.hover();
    await expect.poll(() => requests.length).toBeGreaterThan(0);
    await page.waitForTimeout(500);

    expect(new Set(requests.map(({ pathname }) => pathname))).toEqual(
      new Set(['/v53/fortunes']),
    );
    expect(new Set(requests.map(({ mountedSlots }) => mountedSlots))).toEqual(
      new Set([null]),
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
