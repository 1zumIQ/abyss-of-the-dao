import { expect, test, type Page } from '@playwright/test';

import { getPreviousBeijingWeekId } from '@daoyuan/applause/domain';
import { createRscRequestUrl } from 'vinext/internal/server/app-rsc-cache-busting';
import { wikiGallery, wikiLore, wikiModal, wikiVersionSelect } from './fixtures/app-copy';
import { waitForSettledPage } from './fixtures/settle';
import { modalMessages } from '@daoyuan/modal/messages';

type RscRequest = {
  pathname: string;
  interceptionContext: string | null;
  mountedSlots: string | null;
  prefetch: string | null;
  segmentPrefetch: string | null;
  renderMode: string | null;
};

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
      renderMode: headers['x-vinext-rsc-render-mode'] ?? null,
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

test.describe('production Wiki prefetch budget', { tag: '@production-artifact' }, () => {

  test('mobile intent reuses full content and a shared loading shell', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.mouse.move(8, 100);
    const requests = captureRscRequests(page);

    await page.goto('/v53/lore');
    await expect(page.getByRole('main', { name: "Lore" })).toBeVisible();
    await expect(page.getByRole('button', {
      name: /^Notifications(?:, \d+ unread)?$/u, includeHidden: true,
    })).toBeEnabled();
    // Observe the hydrated, idle shell before exercising intent prefetch.
    await waitForSettledPage(page);

    expect(requests).toEqual([]);

    const tabBar = page.getByRole('navigation', { name: 'Mobile navigation' });
    await tabBar.getByRole('link', { name: 'Changelog' }).tap();
    await expect(page).toHaveURL('/changelog');
    await expect(page.getByRole('main', { name: "Changelog" })).toBeVisible();
    await waitForSettledPage(page);
    requests.splice(0);

    const target = tabBar.getByRole('link', { name: 'Fortunes' });
    const targetPath = await target.getAttribute('href');
    expect(targetPath).toMatch(/^\/v\d+\/fortunes$/u);
    const targetResponse = page.waitForResponse((response) => {
      const url = new URL(response.url());
      return url.pathname === targetPath && url.searchParams.has('_rsc')
        && !response.request().headers()['x-vinext-rsc-render-mode'];
    });
    const targetShellResponse = page.waitForResponse((response) => {
      const url = new URL(response.url());
      return url.pathname === targetPath && url.searchParams.has('_rsc')
        && response.request().headers()['x-vinext-rsc-render-mode'] === 'prefetch-loading-shell';
    });
    await target.hover();
    const response = await targetResponse;
    expect(response.status()).toBe(200);
    expect(await response.finished()).toBeNull();
    const shell = await targetShellResponse;
    expect(shell.status()).toBe(200);
    expect(await shell.finished()).toBeNull();

    expect(requests).toHaveLength(2);
    expect(requests).toEqual(expect.arrayContaining([
      expect.objectContaining({
        pathname: targetPath,
        prefetch: null,
        segmentPrefetch: null,
        renderMode: null,
        interceptionContext: null,
        mountedSlots: null,
      }),
      expect.objectContaining({
        pathname: targetPath,
        prefetch: '1',
        segmentPrefetch: '1',
        renderMode: 'prefetch-loading-shell',
        interceptionContext: null,
        mountedSlots: null,
      }),
    ]));

    await target.click();
    await expect(page).toHaveURL(targetPath!);
    await expect(page.getByRole('main', { name: 'Fortune library' })).toBeVisible();

    expect(requests.filter(({ pathname }) => pathname === targetPath)).toHaveLength(2);
    expect(new Set(requests.map(({ pathname }) => pathname))).toEqual(
      new Set([targetPath]),
    );
  });

  test('only an open Gallery modal contributes mounted-slot request context', async ({ page }) => {
    const requests = captureRscRequests(page);
    const character = encodeURIComponent('林若悠');
    await page.goto(`/v51?q=${character}`);
    await expect(page.getByRole('button', {
      name: /^Notifications(?:, \d+ unread)?$/u, includeHidden: true,
    })).toBeEnabled();
    await page.getByRole('link', { name: 'View 林若悠 details', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: '林若悠', exact: true });
    await expect(dialog).toBeVisible();
    expect(requests.filter(({ pathname }) => pathname === `/modal/v51/characters/${character}`))
      .toContainEqual(expect.objectContaining({ mountedSlots: null }));

    await dialog.getByRole('button', { name: wikiModal('detailVersion') }).click();
    await page.getByRole('menuitem', { name: wikiVersionSelect('history') }).click();
    await page.getByRole('menuitemradio', { name: '5.0', exact: true }).click();
    await expect(page).toHaveURL(`/v50/characters/${character}`);
    await expect(dialog).toBeVisible();
    expect(requests.filter(({ pathname }) => pathname === `/modal/v50/characters/${character}`))
      .toContainEqual(expect.objectContaining({ mountedSlots: expect.stringContaining('slot:modal:') }));

    await dialog.getByRole('button', { name: modalMessages.en.closeDetails }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page).toHaveURL(`/v51?q=${character}`);
    requests.splice(0);
    const tabBar = page.getByRole('navigation', { name: 'Mobile navigation' });
    await tabBar.getByRole('link', { name: 'Changelog' }).tap();
    await expect(page).toHaveURL('/changelog');
    await expect(page.getByRole('main', { name: 'Changelog' })).toBeVisible();
    const changelogRequests = requests.filter(({ pathname }) => pathname === '/changelog');
    expect(changelogRequests.length).toBeGreaterThan(0);
    for (const request of changelogRequests) {
      expect(request.mountedSlots).toBeNull();
      expect(request.interceptionContext).toBeNull();
    }
  });

  test('a prefetched Fortune shell cannot replace an unresolved Lore route', async ({ page }) => {
    await page.goto('/v53');
    await expect(page.getByRole('button', {
      name: /^Notifications(?:, \d+ unread)?$/u, includeHidden: true,
    })).toBeEnabled();
    const sourceCharacter = page.getByRole('link')
      .and(page.locator('a[href^="/v53/characters/"]')).first();
    await expect(sourceCharacter).toBeVisible();
    const tabs = page.getByRole('navigation', { name: 'Mobile navigation' });
    const fortunes = tabs.getByRole('link', { name: 'Fortunes', exact: true });
    const fortunePath = await fortunes.getAttribute('href');
    const shell = page.waitForResponse(response => new URL(response.url()).pathname === fortunePath
      && response.request().headers()['x-vinext-rsc-render-mode'] === 'prefetch-loading-shell');
    const full = page.waitForResponse(response => new URL(response.url()).pathname === fortunePath
      && new URL(response.url()).searchParams.has('_rsc')
      && !response.request().headers()['x-vinext-rsc-render-mode']);
    await fortunes.hover();
    expect(await (await shell).finished()).toBeNull();
    expect(await (await full).finished()).toBeNull();

    const lore = tabs.getByRole('link', { name: 'Lore', exact: true });
    const lorePath = await lore.getAttribute('href');
    let release!: () => void;
    const responseHeld = new Promise<void>((resolve) => { release = resolve; });
    let heldRequests = 0;
    await page.route(url => url.pathname === lorePath && url.searchParams.has('_rsc'), async route => {
      heldRequests += 1;
      await responseHeld;
      await route.continue();
    });
    try {
      await lore.click({ noWaitAfter: true });
      await expect.poll(() => heldRequests).toBeGreaterThan(0);
      await page.evaluate(() => new Promise<void>(resolve => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      }));
      await expect(sourceCharacter).toBeVisible();
      await expect(page.getByRole('main', { name: 'Fortune library' })).toHaveCount(0);
    } finally {
      release();
    }
    await expect(page).toHaveURL(lorePath!);
    await expect(page.getByRole('main', { name: 'Lore', exact: true })).toBeVisible();
  });

  test('rankings stay idle and Gallery links to the concrete latest week', async ({ page }) => {
    await page.setViewportSize({ width: 1_280, height: 720 });
    await page.mouse.move(8, 700);
    const requests = captureRscRequests(page);
    const latestWeekId = getPreviousBeijingWeekId(new Date());

    await page.goto(`/applause/rankings/weekly/${latestWeekId}`);
    await expect(page.getByRole('heading', { name: "Rankings", level: 1 })).toBeVisible();
    // Rankings registers this mobile back link from an effect, including on desktop.
    const mobileBack = page.getByRole('link', { name: 'Back to characters', exact: true, includeHidden: true })
      .filter({ visible: false });
    await expect(mobileBack).toHaveAttribute('href', /^\/v\d+$/u);
    await waitForSettledPage(page);

    expect(requests).toEqual([]);

    const beforeGalleryWeekId = getPreviousBeijingWeekId(new Date());
    await page.goto('/v53');
    const afterGalleryWeekId = getPreviousBeijingWeekId(new Date());
    await expect(page.getByRole('heading', { name: wikiGallery('daoyuanCharacterCatalog') })).toBeVisible();
    const rankingsHref = await page.getByRole('link', { name: "Rankings" }).getAttribute('href');
    expect([
      `/applause/rankings/weekly/${beforeGalleryWeekId}`,
      `/applause/rankings/weekly/${afterGalleryWeekId}`,
    ]).toContain(rankingsHref);
  });

  test('lore directory intent prefetches the entry once and the click reuses it', async ({ page }) => {
    await page.setViewportSize({ width: 1_280, height: 800 });
    await page.mouse.move(8, 780);
    const rscRequests = captureRscRequests(page);
    const documentRequests = captureDocumentRequests(page);
    const targetPath = '/v53/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/103-%E7%82%BC%E8%99%9A%E6%9C%9F';

    await page.goto('/v53/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/102-%E5%8C%96%E7%A5%9E%E6%9C%9F?q=%E6%9C%9F');
    await expect(page.getByRole('heading', { name: '化神期' })).toBeVisible();
    await expect(page.getByRole('button', { name: /^Notifications(?:, \d+ unread)?$/u })).toBeEnabled();
    await waitForSettledPage(page);

    expect(rscRequests).toEqual([]);
    documentRequests.splice(0);

    const directory = page.getByRole('navigation', { name: wikiLore('loreDirectory') });
    const target = directory.getByRole('link', { name: '炼虚期' });
    // Directory entries prefetch the complete entry, with the search query, on intent.
    const prefetched = page.waitForResponse((response) => {
      const url = new URL(response.url());
      return url.pathname === targetPath && url.searchParams.has('_rsc')
        && !response.request().headers()['x-vinext-rsc-render-mode'];
    });
    await target.hover();
    const response = await prefetched;
    expect(await response.finished()).toBeNull();
    expect(response.status()).toBe(200);
    expect(new URL(response.url()).searchParams.get('q')).toBe('期');
    expect(response.headers()['cache-control']).toMatch(/private|no-store/u);
    expect(response.headers()['cdn-cache-control']).toBeUndefined();
    expect(response.headers()['cache-tag']).toBeUndefined();
    const fullRequests = () => rscRequests.filter((entry) => entry.pathname === targetPath
      && entry.renderMode === null);
    expect(fullRequests()).toEqual([
      expect.objectContaining({
        interceptionContext: null,
        mountedSlots: null,
        prefetch: null,
        segmentPrefetch: null,
      }),
    ]);

    await target.click();
    await expect(page).toHaveURL(/\/103-%E7%82%BC%E8%99%9A%E6%9C%9F\?q=%E6%9C%9F$/u);
    await expect(page.getByRole('heading', { name: '炼虚期' })).toBeVisible();
    expect(documentRequests).toEqual([]);
    expect(fullRequests()).toHaveLength(1);
    expect(new Set(rscRequests.map(({ pathname }) => pathname))).toEqual(new Set([targetPath]));
  });

  for (const target of [
    {
      name: 'Lore category entries',
      source: `/v54/lore/${encodeURIComponent('境界体系')}`,
      region: (page: Page) => page.getByRole('region', { name: 'Lore content' }),
    },
    {
      name: 'character previous and next',
      source: `/v54/characters/${encodeURIComponent('林若悠')}`,
      region: (page: Page) => page.getByRole('main', { name: '林若悠 detail page' }),
    },
  ]) {
    test(`${target.name} prefetch on intent, never by scrolling into view`, async ({ page }) => {
      await page.setViewportSize({ width: 1_280, height: 800 });
      await page.mouse.move(1, 1);
      const rscRequests = captureRscRequests(page);
      await page.goto(target.source);
      await expect(page.getByRole('button', { name: /^Notifications(?:, \d+ unread)?$/u })).toBeEnabled();
      const links = target.region(page).getByRole('link');
      await expect(links.first()).toBeVisible();

      // Bring every link of the region into view without pointer intent.
      const linkCount = await links.count();
      for (let index = 0; index < linkCount; index += 1) {
        await links.nth(index).evaluate((link) => link.scrollIntoView({ block: 'center', behavior: 'instant' }));
      }
      await waitForSettledPage(page);
      expect(rscRequests).toEqual([]);

      const internal = links.and(page.locator(`[href^="/v54/"]`));
      const hrefs = await internal.evaluateAll((anchors) => anchors.map((anchor) => anchor.getAttribute('href')));
      const [hovered, focused] = [...new Set(hrefs)].slice(-2).map((href) => new URL(href!, page.url()).pathname);
      expect(focused).toBeDefined();
      const fullPrefetch = (pathname: string) => page.waitForResponse((response) => {
        const url = new URL(response.url());
        return url.pathname === pathname && url.searchParams.has('_rsc')
          && !response.request().headers()['x-vinext-rsc-render-mode'];
      });
      const hoveredResponse = fullPrefetch(hovered!);
      await internal.and(page.locator(`[href="${hovered}"]`)).first().hover();
      expect(await (await hoveredResponse).finished()).toBeNull();
      const focusedResponse = fullPrefetch(focused!);
      await internal.and(page.locator(`[href="${focused}"]`)).first().focus();
      expect(await (await focusedResponse).finished()).toBeNull();
      expect(new Set(rscRequests.map(({ pathname }) => pathname))).toEqual(new Set([hovered, focused]));
    });
  }

  for (const target of [
    {
      name: 'Lore category card',
      source: '/v53/lore',
      sourceName: 'Lore',
      linkName: '境界体系',
      heading: '境界体系',
    },
    {
      name: 'Markdown internal link',
      source: `/v53/characters/${encodeURIComponent('林若悠')}`,
      sourceName: '林若悠 detail page',
      linkName: '境界',
      heading: '境界',
    },
  ]) {
    test(`${target.name} prefetches a shared full RSC and reuses it on click`, async ({ page, request }) => {
      await page.setViewportSize({ width: 1_280, height: 800 });
      await page.mouse.move(8, 100);
      const rscRequests = captureRscRequests(page);
      const documentRequests = captureDocumentRequests(page);
      await page.goto(target.source);
      const link = page.getByRole('main', { name: target.sourceName, exact: true })
        .getByRole('link', { name: target.linkName, exact: true });
      await expect(link).toBeVisible();
      await expect(page.getByRole('button', { name: /^Notifications(?:, \d+ unread)?$/u })).toBeEnabled();
      await waitForSettledPage(page);
      expect(rscRequests).toEqual([]);
      documentRequests.splice(0);

      const href = await link.getAttribute('href');
      if (!href) throw new Error('A public Wiki link is missing its href');
      const pathname = new URL(href, page.url()).pathname;
      await expect.poll(async () => {
        const response = await request.get(`${pathname}?_rsc`, { headers: { RSC: '1' } });
        await response.body();
        return response.headers()['x-vinext-cache'];
      }).toBe('HIT');

      const prefetched = page.waitForResponse((response) => {
        const url = new URL(response.url());
        return url.pathname === pathname && url.searchParams.has('_rsc')
          && !response.request().headers()['next-router-prefetch']
          && !response.request().headers()['x-vinext-rsc-render-mode'];
      });
      await link.hover();
      const response = await prefetched;
      await response.finished();
      expect(response.headers()['x-vinext-cache']).toBe('HIT');

      await link.click();
      await expect(page).toHaveURL(href);
      await expect(page.getByRole('heading', { name: target.heading, level: 1, exact: true })).toBeVisible();
      expect(documentRequests).toEqual([]);
      expect(rscRequests.filter((entry) => entry.pathname === pathname
        && entry.prefetch === null && entry.renderMode === null)).toHaveLength(1);
    });
  }

  for (const { pathname, hasLoadingBoundary } of [
    { pathname: '/v53/lore', hasLoadingBoundary: false },
    { pathname: '/v53/fortunes', hasLoadingBoundary: true },
  ]) {
    test(`${pathname} prefetches ${hasLoadingBoundary ? 'a shared loading shell' : 'only the route tree'} with source state intact`, async ({ request }) => {
      const headers = new Headers({
        Accept: 'text/x-component', RSC: '1', Cookie: 'daoyuan.locale=en',
        'Next-Router-Prefetch': '1', 'Next-Router-Segment-Prefetch': '1',
        'X-Vinext-Rsc-Render-Mode': 'prefetch-loading-shell',
        'Next-Router-State-Tree': encodeURIComponent(JSON.stringify(['v53', {}])),
        'Next-Url': '/v53', 'X-Vinext-Rsc-State-Fingerprint': 'gallery-source-state',
      });
      const url = await createRscRequestUrl(pathname, headers);
      const readShell = () => request.get(url, { headers: Object.fromEntries(headers) });
      const first = await readShell();
      expect(first.status()).toBe(200);
      const body = await first.body();
      if (hasLoadingBoundary) {
        await expect.poll(async () => (await readShell()).headers()['x-vinext-cache']).toBe('HIT');
      }
      const repeated = await readShell();
      expect(await repeated.body()).toEqual(body);
      if (!hasLoadingBoundary) {
        expect(repeated.headers()['x-vinext-cache']).toMatch(/^(?:MISS|BYPASS)$/u);
        expect(repeated.headers()['cache-control']).toContain('no-store');
      }

      // A shell must never satisfy a complete-navigation lookup.
      const navigation = await request.get(await createRscRequestUrl(pathname, new Headers({ RSC: '1' })), {
        headers: { RSC: '1', Cookie: 'daoyuan.locale=en' },
      });
      expect(navigation.status()).toBe(200);
      expect(await navigation.body()).not.toEqual(body);
    });
  }

});

test.describe('built Wiki response cache', { tag: '@built-cache' }, () => {
  for (const [kind, path] of [
    ['character', `/modal/v53/characters/${encodeURIComponent('林若悠')}`],
    ['Lore', `/modal/v53/lore/${encodeURIComponent('境界体系')}/${encodeURIComponent('10-境界')}`],
    ['Workshop character', '/modal/vws/characters/0198c0de-0000-7000-8000-000000000001'],
  ] as const) test(`${kind} Modal ISR shares a complete projection across backgrounds and isolates locales`, async ({ request }) => {
    const bodies: string[] = [];
    for (const locale of ['en', 'zh']) {
      const read = async (background: string, mountedSlots?: string) => {
        const headers = new Headers({
          RSC: '1', Accept: 'text/x-component', Cookie: `daoyuan.locale=${locale}`,
          'Next-Url': background,
          'Next-Router-State-Tree': encodeURIComponent(JSON.stringify([background, {}])),
          'X-Vinext-RSC-State-Fingerprint': background,
        });
        if (mountedSlots) headers.set('X-Vinext-Mounted-Slots', mountedSlots);
        const url = await createRscRequestUrl(path, headers);
        return request.get(url, { headers: Object.fromEntries(headers) });
      };
      const first = await read('/v53');
      expect(first.status()).toBe(200);
      expect(first.headers()['content-type']).toContain('text/x-component');
      expect(first.headers()['x-vinext-cache']).toBe('MISS');
      expect((await first.body()).byteLength).toBeGreaterThan(0);
      await expect.poll(async () => {
        const response = await read('/v53');
        await response.body();
        return response.headers()['x-vinext-cache'];
      }).toBe('HIT');
      const gallery = await read('/v53');
      const body = await gallery.body();
      const active = await read('/changelog', 'slot:modal:/[locale]/(route-modal)');
      expect(active.status()).toBe(200);
      expect(active.headers()['x-vinext-cache']).toBe('HIT');
      expect(active.headers().etag).toBe(gallery.headers().etag);
      expect(await active.body()).toEqual(body);
      bodies.push(body.toString());
    }
    expect(bodies[0]).not.toBe(bodies[1]);
  });

  test('negotiated Markdown reuses a stored response without replacing the HTML or RSC', async ({ request }) => {
    const path = `/v53/characters/${encodeURIComponent('林若悠')}`;
    const markdown = async () => {
      const response = await request.get(path, { headers: { Accept: 'text/markdown' } });
      expect(response.status()).toBe(200);
      expect(response.headers()['content-type']).toContain('text/markdown');
      expect(response.headers().vary?.split(/,\s*/u).map(value => value.toLowerCase())).toContain('accept');
      await response.body();
      return response.headers()['x-vinext-cache'];
    };
    await expect.poll(markdown).toBe('HIT');
    const html = await request.get(path, { headers: { Accept: 'text/html' } });
    expect(html.headers()['content-type']).toContain('text/html');
    const rsc = await request.get(`${path}?_rsc`, { headers: { RSC: '1', Accept: 'text/x-component' } });
    expect(rsc.headers()['content-type']).toContain('text/x-component');
  });

});

test.describe('production Wiki prefetch budget', { tag: '@production-artifact' }, () => {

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
