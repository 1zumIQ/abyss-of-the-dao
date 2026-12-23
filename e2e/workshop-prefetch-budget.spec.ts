import { expect, test, type APIResponse, type Page } from '@playwright/test';
import { notificationMessages } from '@daoyuan/notifications/ui/messages';
import { localPreviewMessages } from '@daoyuan/previewer/ui/messages';
import { registryMessages } from '@daoyuan/registry/messages';
import { application, siteNavigation } from '@daoyuan/workshop/testing/messages';
import { messages as workshopShellMessages } from '@daoyuan/workshop-client/shell/messages';
import { copy } from './fixtures/copy';
import { waitForSettledPage } from './fixtures/settle';

const registry = copy(registryMessages);
const preview = copy(localPreviewMessages);
const notifications = copy(notificationMessages)('notifications');

type RscRequest = {
  pathname: string;
  prefetch: string | null;
};

function captureNavigationRscRequests(page: Page): RscRequest[] {
  const requests: RscRequest[] = [];
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (!url.searchParams.has('_rsc')) return;
    const headers = request.headers();
    requests.push({
      pathname: url.pathname,
      prefetch: headers['next-router-prefetch'] ?? null,
    });
  });
  return requests;
}

test.describe('production Workshop navigation prefetch budget', { tag: '@production-artifact' }, () => {

  test('mobile intent prefetches the target route and the click reuses it', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.mouse.move(8, 100);
    const requests = captureNavigationRscRequests(page);

    await page.goto('/workshop/');
    await expect(page.getByRole('heading', { name: registry('public_directory') })).toBeVisible();
    await expect(page.getByRole('button', {
      name: notifications, includeHidden: true,
    })).toBeEnabled();
    // Observe the hydrated, idle navigation without intent before testing hover.
    await waitForSettledPage(page);

    expect(requests).toEqual([]);

    const tabBar = page.getByRole('navigation', {
      name: copy(workshopShellMessages)('workshopmobileshell.daoyuanWorkshopTabNavigation'),
    });
    const target = tabBar.getByRole('link', {
      name: copy(siteNavigation)('sitenavigation.localConfigurationTab'), exact: true,
    });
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
      page.getByRole('region', { name: copy(application)('localpreviewpageheader.configuration'), exact: true }),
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
    const dock = page.getByRole('region', { name: preview('preview') });
    const target = dock.getByRole('link', { name: preview('view_full_preview') });
    await expect(target).toBeVisible();
    await expect(page.getByRole('button', { name: notifications })).toBeEnabled();
    await waitForSettledPage(page);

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

  test('directory cards fully prefetch on intent and reuse the shared response after reload', async ({ page, request }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.mouse.move(1, 1);
    const requests = captureNavigationRscRequests(page);
    await page.goto('/workshop/');

    const cards = page.getByRole('region', { name: registry('public_content') }).getByRole('article');
    await expect.poll(() => cards.count()).toBeGreaterThanOrEqual(3);
    const links = cards.getByRole('heading').getByRole('link');
    const packageRequests = () => requests.filter(({ pathname }) =>
      pathname.startsWith('/workshop/packages/') || pathname.startsWith('/workshop/publishers/'));

    for (let step = 0; step < 6; step += 1) await page.mouse.wheel(0, 600);
    await waitForSettledPage(page);
    expect(packageRequests()).toEqual([]);

    // Return to rendered cards before choosing stable hrefs from the virtualized directory.
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
    await expect(links.nth(2)).toBeVisible();
    const targetName = await links.nth(0).innerText();
    const targetPaths = await Promise.all([0, 1, 2].map(async (index) => {
      const href = await links.nth(index).getAttribute('href');
      if (!href) throw new Error('A directory card is missing its package link');
      return new URL(href, page.url()).pathname;
    }));
    const targetLink = (index: number) => page.getByRole('link')
      .and(page.locator(`[href="${targetPaths[index]}"]`));
    // A complete prefetch may also fetch a shell for optimistic navigation.
    const targetRequests = (index: number) =>
      packageRequests().filter(({ pathname, prefetch }) => pathname === targetPaths[index] && prefetch === null).length;

    // Warm the canonical ISR entry; the browser's contextual prefetch must reuse it.
    await expect.poll(async () => {
      const response = await request.get(`${targetPaths[0]}?_rsc`, { headers: { RSC: '1' } });
      await response.body();
      return response.headers()['x-vinext-cache'];
    }).toBe('HIT');
    const isFullTargetResponse = (response: import('@playwright/test').Response) => {
      const url = new URL(response.url());
      return url.pathname === targetPaths[0] && url.searchParams.has('_rsc')
        && response.request().headers()['next-router-prefetch'] === undefined;
    };
    const prefetched = page.waitForResponse(isFullTargetResponse);
    await targetLink(0).hover();
    const response = await prefetched;
    await response.finished();
    expect(response.headers()['x-vinext-cache']).toBe('HIT');
    await targetLink(1).focus();
    await expect.poll(() => targetRequests(1)).toBe(1);
    await targetLink(2).dispatchEvent('touchstart');
    await expect.poll(() => targetRequests(2)).toBe(1);
    expect(new Set(packageRequests().map(({ pathname }) => pathname))).toEqual(new Set(targetPaths));

    await targetLink(0).click();
    await expect(page).toHaveURL(targetPaths[0]!);
    await expect(page.getByRole('heading', { name: targetName, exact: true }).first()).toBeVisible();
    expect(targetRequests(0)).toBe(1);

    const repeatedPrefetch = page.waitForResponse(isFullTargetResponse);
    await page.goto('/workshop/');
    await targetLink(0).hover();
    const repeated = await repeatedPrefetch;
    await repeated.finished();
    expect(repeated.headers()['x-vinext-cache']).toBe('HIT');
    expect(targetRequests(0)).toBe(2);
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
