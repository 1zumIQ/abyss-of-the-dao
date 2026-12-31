import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { developmentPort } from '@daoyuan/config/development-ports';

import { DEFAULT_VERSION_KEY, VERSION_LABELS } from '@daoyuan/content/versioning';
import { translate } from '@daoyuan/i18n/core';
import { localizedPathname, publicPathname, type LocaleBasePath } from '@daoyuan/i18n/routing';
import { registryMessages } from '@daoyuan/registry/messages';
import { gallery, route } from '@daoyuan/wiki/testing/messages';
import { application } from '@daoyuan/workshop/testing/messages';
import { copy } from './fixtures/copy';
import { wikiOrigin } from './fixtures/wiki-origin';

type Locale = 'en' | 'zh';
type LocaleText = Record<Locale, string>;
type PageRoute = {
  path: string;
  heading: LocaleText;
  /** How long a fresh document may take to hydrate; the default expect timeout when absent. */
  hydrationTimeout?: number;
};
type LocaleFrame = { path: string; lang: string; heading: string };
type Zone = {
  name: string;
  baseURL: string;
  basePath: LocaleBasePath;
  routes: readonly [PageRoute, PageRoute];
  noJavaScript: { browserLocale: string; cookie: Locale };
  /** The first page's list, whose items lead to pages at this path below the locale's address. */
  itemPath: string;
  navigation: { name: LocaleText; target: LocaleText };
  search: LocaleText;
  description: LocaleText;
  readyButton?: Record<Locale, RegExp>;
};

function localized<Key extends string>(messages: Record<Locale, Record<Key, string>>, key: Key): LocaleText {
  return { en: messages.en[key], zh: messages.zh[key] };
}

const localeCookie = 'daoyuan.locale';
// The development Workshop sends its client as several hundred unbundled
// modules through the Wiki's proxy, and its pages render their content once
// those hydrate. With every suite worker loading pages from the same
// development servers, a fresh Workshop document can outlast the default 10 s.
const workshopDocumentHydration = 20_000;
const frameStorageKey = 'daoyuan.e2e.locale-frames';
const settings = { en: 'Settings', zh: '设置' } as const;
const languageSection = { en: 'Language', zh: '语言' } as const;
const sectionToggle = { en: /^Switch section:/u, zh: /^切换栏目：/u } as const;
const zones: readonly [Zone, Zone] = [
  {
    name: 'Wiki',
    baseURL: process.env.WIKI_PLAYWRIGHT_BASE_URL ?? process.env.PLAYWRIGHT_BASE_URL ?? wikiOrigin,
    basePath: '',
    routes: [
      { path: '/v54', heading: localized(gallery, 'daoyuanCharacterCatalog') },
      { path: '/changelog', heading: localized(route, 'versionChangelog') },
    ],
    noJavaScript: { browserLocale: 'en-US', cookie: 'zh' },
    itemPath: '/v54/characters/',
    navigation: {
      name: { en: 'Main navigation', zh: '主导航' },
      target: { en: 'Changelog', zh: '更新日志' },
    },
    search: localized(gallery, 'searchCharacters'),
    description: {
      en: copy(route, 'en')('galleryDescription', { p0: VERSION_LABELS.v54 }),
      zh: copy(route, 'zh')('galleryDescription', { p0: VERSION_LABELS.v54 }),
    },
  },
  {
    name: 'Workshop',
    baseURL: process.env.WORKSHOP_PLAYWRIGHT_BASE_URL ?? `http://127.0.0.1:${developmentPort('workshop', process.env)}`,
    basePath: '/workshop',
    routes: [
      { path: '/workshop', heading: localized(application, 'metadata.publicDirectory'), hydrationTimeout: workshopDocumentHydration },
      { path: '/workshop/configurations', heading: localized(application, 'localpreviewpageheader.configuration') },
    ],
    noJavaScript: { browserLocale: 'zh-CN', cookie: 'en' },
    itemPath: '/workshop/packages/',
    navigation: {
      name: { en: 'DaoYuan Workshop main navigation', zh: '道渊工坊主导航' },
      target: localized(registryMessages, 'local_preview'),
    },
    search: localized(registryMessages, 'search_public_content'),
    description: localized(application, 'metadata.publicDirectoryDescription'),
    readyButton: { en: /^Notifications(?:, \d+ unread)?$/u, zh: /^通知(?:，\d+ 条未读)?$/u },
  },
];
const [wiki, workshop] = zones;
const renderingErrors = new WeakMap<Page, string[]>();

test.use({ isMobile: false, hasTouch: false, viewport: { width: 1280, height: 900 } });
test.beforeEach(({ page }) => {
  const errors: string[] = [];
  renderingErrors.set(page, errors);
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => {
    if (message.type() === 'error' && /hydrat|Minified React error|react\.dev\/errors\//iu.test(message.text())) {
      errors.push(message.text());
    }
  });
});
test.afterEach(({ page }) => {
  expect(renderingErrors.get(page), 'Page execution and hydration must complete without errors').toEqual([]);
});

async function setLocaleCookie(context: BrowserContext, baseURL: string, locale: Locale) {
  await context.addCookies([{ name: localeCookie, value: locale, url: baseURL }]);
}

/** A page shows its locale's address: Chinese at `/zh/...`, English unprefixed. */
async function expectRoute(page: Page, zone: Zone, route: PageRoute, locale: Locale) {
  await expect.poll(() => new URL(page.url()).pathname.replace(/\/$/u, ''))
    .toBe(localizedPathname(route.path, locale, zone.basePath));
  await expect(page.locator('html')).toHaveAttribute('lang', locale);
  await expect(page.getByRole('heading', { level: 1, name: route.heading[locale], exact: true }))
    .toBeVisible({ timeout: route.hydrationTimeout });
  await expect(page.getByRole('heading', { level: 1, name: route.heading[locale === 'en' ? 'zh' : 'en'], exact: true })).toHaveCount(0);
  if (zone.readyButton) {
    await expect(page.getByRole('button', { name: zone.readyButton[locale] }))
      .toBeEnabled({ timeout: route.hydrationTimeout });
  }
}

async function recordLocaleFrames(page: Page) {
  await page.addInitScript(storageKey => {
    let previous = '';
    const record = () => {
      const heading = document.querySelector<HTMLElement>('main h1, main [role="heading"][aria-level="1"]');
      const style = heading && getComputedStyle(heading);
      const visible = heading && style && heading.getClientRects().length > 0
        && style.visibility === 'visible' && style.display !== 'none' && style.opacity !== '0';
      const text = visible ? heading.getAttribute('aria-label') ?? heading.textContent?.trim() : null;
      if (text) {
        const frame = { path: location.pathname, lang: document.documentElement.lang, heading: text };
        const serialized = JSON.stringify(frame);
        if (serialized !== previous) {
          const frames = JSON.parse(sessionStorage.getItem(storageKey) ?? '[]') as unknown[];
          sessionStorage.setItem(storageKey, JSON.stringify([...frames, frame]));
          previous = serialized;
        }
      }
      requestAnimationFrame(record);
    };
    requestAnimationFrame(record);
  }, frameStorageKey);
}

async function readFrames(page: Page): Promise<LocaleFrame[]> {
  return page.evaluate(key => JSON.parse(sessionStorage.getItem(key) ?? '[]') as LocaleFrame[], frameStorageKey);
}

async function keepFramesFrom(page: Page, heading: string) {
  await expect.poll(async () => (await readFrames(page)).some(frame => frame.heading === heading)).toBe(true);
  await page.evaluate(({ key, heading }) => {
    const frames = JSON.parse(sessionStorage.getItem(key) ?? '[]') as LocaleFrame[];
    sessionStorage.setItem(key, JSON.stringify(frames.slice(frames.findIndex(frame => frame.heading === heading))));
  }, { key: frameStorageKey, heading });
}

async function expectLocaleFrames(page: Page, locale: Locale, routes: readonly PageRoute[]) {
  await expect.poll(async () => {
    const frames = await readFrames(page);
    return routes.every(route => frames.some(frame => frame.lang === locale && frame.heading === route.heading[locale]));
  }).toBe(true);
  const frames = await readFrames(page);
  const opposite = routes.map(route => route.heading[locale === 'en' ? 'zh' : 'en']);
  expect(frames.length, 'Rendered-frame evidence must not be empty').toBeGreaterThan(0);
  expect(frames.filter(frame => frame.lang !== locale || opposite.includes(frame.heading))).toEqual([]);
}

async function navigateToTarget(page: Page, zone: Zone, locale: Locale) {
  await page.getByRole('button', { name: sectionToggle[locale] }).click();
  await page.getByRole('navigation', { name: zone.navigation.name[locale], exact: true })
    .getByRole('link', { name: zone.navigation.target[locale], exact: true }).click();
}

/** Chooses `locale` once in the settings of the zone's first page, read in the other language. */
async function switchLanguage(page: Page, zone: Zone, locale: Locale) {
  const current = locale === 'en' ? 'zh' : 'en';
  await page.getByRole('button', { name: settings[current], exact: true }).click();
  const dialog = page.getByRole('dialog', { name: settings[current], exact: true });
  await dialog.getByRole('button', { name: languageSection[current], exact: true }).click();
  await dialog.getByRole('combobox').selectOption(locale);
  // Searching the whole document catches stale metadata left outside <head>.
  await expect.poll(() => page.locator('meta[name="description"]')
    .evaluateAll(elements => elements.map(element => element.getAttribute('content'))))
    .toEqual([zone.description[locale]]);
  await expect(page.locator('html')).toHaveAttribute('lang', locale);
  // The refreshed route keeps the dialog and its selected section mounted.
  const translatedDialog = page.getByRole('dialog', { name: settings[locale], exact: true });
  await expect(translatedDialog.getByRole('combobox')).toHaveValue(locale);
  await page.keyboard.press('Escape');
  await expect(translatedDialog).toHaveCount(0);
}

for (const zone of zones) {
  test.describe(`${zone.name} locale`, () => {
    test.use({ baseURL: zone.baseURL, locale: 'en-US' });

    test('renders the cookie language in the first response without JavaScript', async ({ browser }) => {
      const { browserLocale, cookie } = zone.noJavaScript;
      const context = await browser.newContext({ baseURL: zone.baseURL, javaScriptEnabled: false, locale: browserLocale });
      try {
        await setLocaleCookie(context, zone.baseURL, cookie);
        const page = await context.newPage();
        expect((await page.goto(zone.routes[0].path, { waitUntil: 'domcontentloaded' }))?.status()).toBe(200);
        await expect(page.locator('html')).toHaveAttribute('lang', cookie);
        const route = zone.routes[0];
        await expect(page.getByRole('heading', { level: 1, name: route.heading[cookie], exact: true })).toBeVisible();
        await expect(page.getByRole('button', { name: settings[cookie], exact: true })).toBeVisible();
        await expect(page.getByRole('button', { name: settings[cookie === 'en' ? 'zh' : 'en'], exact: true })).toHaveCount(0);
      } finally {
        await context.close();
      }
    });

    test('lists linked Chinese content at a Chinese address for a crawler without JavaScript or a preference', async ({ browser }) => {
      const context = await browser.newContext({ baseURL: zone.baseURL, javaScriptEnabled: false, locale: 'en-US' });
      try {
        const page = await context.newPage();
        const path = localizedPathname(zone.routes[0].path, 'zh', zone.basePath);
        const response = await page.goto(path, { waitUntil: 'domcontentloaded' });
        expect(response?.status()).toBe(200);
        expect(response?.request().redirectedFrom()).toBeNull();
        expect(new URL(page.url()).pathname).toBe(path);
        await expect(page.locator('html')).toHaveAttribute('lang', 'zh');
        // Named links into the list's own pages, at the address of the language being read.
        const items = page.getByRole('main').getByRole('link', { name: /\S/u })
          .and(page.locator(`[href^="${localizedPathname(zone.itemPath, 'zh', zone.basePath)}"]`));
        await expect(items.first()).toBeVisible();
        if (zone === wiki) {
          // Alternates resolve against the configured site origin, which need not be the test host.
          const zhAlternate = await page.locator('link[rel="alternate"][hreflang="zh"]').getAttribute('href');
          expect(new URL(zhAlternate ?? '', zone.baseURL).pathname).toBe(path);
        }
        expect((await context.cookies()).find(({ name }) => name === localeCookie)).toBeUndefined();
      } finally {
        await context.close();
      }
    });

    test('replaces stale English history through forward, back, and refresh', async ({ page, context, baseURL }) => {
      await recordLocaleFrames(page);
      await page.goto(zone.routes[0].path);
      await expectRoute(page, zone, zone.routes[0], 'en');
      await navigateToTarget(page, zone, 'en');
      await expectRoute(page, zone, zone.routes[1], 'en');
      await page.goBack();
      await switchLanguage(page, zone, 'zh');
      await expectRoute(page, zone, zone.routes[0], 'zh');
      await keepFramesFrom(page, zone.routes[0].heading.zh);
      await page.goForward();
      await expectRoute(page, zone, zone.routes[1], 'zh');
      await page.goBack();
      await page.reload();
      await expectRoute(page, zone, zone.routes[0], 'zh');
      await expectLocaleFrames(page, 'zh', zone.routes);
      expect((await context.cookies(baseURL!)).find(({ name }) => name === localeCookie)?.value).toBe('zh');
    });

    test('preserves the current search input while changing language', async ({ page }) => {
      await page.goto(zone.routes[0].path);
      await expectRoute(page, zone, zone.routes[0], 'en');
      const search = page.getByRole('searchbox', { name: zone.search.en, exact: true });
      await search.fill('林若悠');

      await switchLanguage(page, zone, 'zh');

      const translatedSearch = page.getByRole('searchbox', { name: zone.search.zh, exact: true });
      await expect(translatedSearch).toBeVisible();
      await expect(translatedSearch).toHaveValue('林若悠');
      await expectRoute(page, zone, zone.routes[0], 'zh');
    });

    test('leaves a Chinese address for English with one choice', async ({ page }) => {
      await page.goto(localizedPathname(zone.routes[0].path, 'zh', zone.basePath));
      await expectRoute(page, zone, zone.routes[0], 'zh');

      await switchLanguage(page, zone, 'en');

      await expectRoute(page, zone, zone.routes[0], 'en');
    });

    test('continues in the saved language from a shared Chinese address', async ({ page, context }) => {
      await setLocaleCookie(context, zone.baseURL, 'en');
      await page.goto(localizedPathname(zone.routes[0].path, 'zh', zone.basePath));
      await expectRoute(page, zone, zone.routes[0], 'zh');

      await navigateToTarget(page, zone, 'zh');

      await expectRoute(page, zone, zone.routes[1], 'en');
    });
  });
}

test.describe('cross-zone and modal locale routing', () => {
  test.use({ baseURL: wiki.baseURL, locale: 'en-US' });

  test('renders a localized Workshop 404 for an unavailable public package', async ({ page, context, baseURL }) => {
    await setLocaleCookie(context, baseURL!, 'zh');
    const response = await page.goto('/workshop/packages/mod%3Adaoyuan.acceptance-missing');
    expect(response?.status()).toBe(404);
    await expect(page.locator('html')).toHaveAttribute('lang', 'zh');
    // The Workshop names the missing package once its client recovery has hydrated.
    await expect(page.getByRole('heading', { name: '未找到内容', exact: true }))
      .toBeVisible({ timeout: workshopDocumentHydration });
    await expect(page.getByRole('link', { name: '返回目录', exact: true })).toHaveAttribute('href', '/workshop/zh');
  });

  test('preserves Chinese and public URLs across Wiki and Workshop', async ({ page, context, baseURL }) => {
    const origin = new URL(baseURL!).origin;
    await setLocaleCookie(context, baseURL!, 'zh');
    await recordLocaleFrames(page);
    await page.goto(wiki.routes[0].path);
    await page.getByRole('link', { name: '道渊工坊', exact: true }).click();
    await expectRoute(page, workshop, workshop.routes[0], 'zh');
    expect(new URL(page.url()).origin).toBe(origin);
    // A shortcut's name is its label followed by its description.
    await page.getByRole('navigation', { name: translate(registryMessages, 'zh', 'workshop_shortcuts'), exact: true })
      .getByRole('link', { name: translate(registryMessages, 'zh', 'local_preview') }).click();
    await expectRoute(page, workshop, workshop.routes[1], 'zh');
    await page.getByRole('link', { name: '返回 WIKI', exact: true }).click();
    const homeRoute = { ...wiki.routes[0], path: `/${DEFAULT_VERSION_KEY}` };
    await expectRoute(page, wiki, homeRoute, 'zh');
    await expectLocaleFrames(page, 'zh', [wiki.routes[0], homeRoute, ...workshop.routes]);
    expect(new URL(page.url()).origin).toBe(origin);
    // English is never addressed by prefix; Chinese pages carry `/zh`.
    expect((await readFrames(page)).map(({ path }) => path))
      .not.toContainEqual(expect.stringMatching(/^\/en(?:\/|$)|^\/workshop\/en(?:\/|$)/u));
  });

  test('keeps Chinese modal open, close, and back navigation on locale addresses', async ({ page, context, baseURL }) => {
    const modal = page.getByRole('dialog').and(page.locator('[aria-modal="true"]'));
    await setLocaleCookie(context, baseURL!, 'zh');
    await page.goto(wiki.routes[0].path);
    const character = page.getByRole('link', { name: /^查看 .+ 详情$/u }).first();
    const target = await character.getAttribute('href');
    expect(target).toMatch(/^\/zh\/v54\/characters\/[^/]+$/u);
    // The open modal shows its canonical address, which names no locale.
    const modalPath = publicPathname(target!);
    await character.click();
    await expect(modal).toBeVisible();
    await expect(modal).not.toHaveAttribute('aria-busy', 'true');
    await expect.poll(() => new URL(page.url()).pathname).toBe(modalPath);
    await page.keyboard.press('Escape');
    await expectRoute(page, wiki, wiki.routes[0], 'zh');
    await character.click();
    await expect(modal).toBeVisible();
    await expect(modal).not.toHaveAttribute('aria-busy', 'true');
    await expect.poll(() => new URL(page.url()).pathname).toBe(modalPath);
    await page.goBack();
    await expect(modal).toHaveCount(0);
    await expectRoute(page, wiki, wiki.routes[0], 'zh');
  });
});
