import { expect, it } from 'vitest';
import {
  localeAlternates,
  localizedHref,
  localizedPathname,
  localizedSitemapEntries,
  openGraphLocale,
  publicPathname,
  requestLocale,
} from '@daoyuan/i18n/routing';

it('normalizes hidden locales without changing public paths or adjacent segments', () => {
  expect(publicPathname('/zh/v54')).toBe('/v54');
  expect(publicPathname('/v54')).toBe('/v54');
  expect(publicPathname('/en')).toBe('/');
  expect(publicPathname('/workshop/zh/configurations', '/workshop')).toBe('/workshop/configurations');
  expect(publicPathname('/workshop/en', '/workshop')).toBe('/workshop');
  expect(publicPathname('/english')).toBe('/english');
  expect(publicPathname('/workshops/zh', '/workshop')).toBe('/workshops/zh');
});

it('resolves a request locale from its prefix, saved preference, Accept-Language, then English', () => {
  const request = (path: string, headers: Record<string, string> = {}) => new Request(`https://wiki.example${path}`, { headers });
  expect(requestLocale(request('/zh/v55', { cookie: 'daoyuan.locale=en' }))).toBe('zh');
  expect(requestLocale(request('/v55', { cookie: 'daoyuan.locale=zh', 'accept-language': 'en' }))).toBe('zh');
  expect(requestLocale(request('/v55', { 'accept-language': 'fr;q=1, en;q=0.4, zh-CN;q=0.8' }))).toBe('zh');
  expect(requestLocale(request('/v55', { 'accept-language': 'zh;q=0, fr' }))).toBe('en');
  expect(requestLocale(request('/v55'))).toBe('en');
  expect(requestLocale(request('/workshop/zh/x'), '/workshop')).toBe('zh');
});

it.each([
  ['/v54/characters/Lin', 'en', '', '/v54/characters/Lin'],
  ['/v54/characters/Lin', 'zh', '', '/zh/v54/characters/Lin'],
  ['/zh/v54/characters/Lin', 'en', '', '/v54/characters/Lin'],
  ['/zh/v54', 'zh', '', '/zh/v54'],
  ['/', 'zh', '', '/zh'],
  ['/workshop/packages/x', 'zh', '/workshop', '/workshop/zh/packages/x'],
  ['/workshop', 'zh', '/workshop', '/workshop/zh'],
  ['/workshop/zh/packages/x', 'en', '/workshop', '/workshop/packages/x'],
  ['/legal/terms', 'zh', '/workshop', '/legal/terms'],
] as const)('addresses %s in %s under base path "%s" as %s', (pathname, locale, basePath, expected) => {
  expect(localizedPathname(pathname, locale, basePath)).toBe(expected);
});

it.each([
  ['/v54/characters/Lin?tab=lore#top', 'zh', '/zh/v54/characters/Lin?tab=lore#top'],
  ['/zh/v54', 'en', '/v54'],
  ['/workshop?query=snow', 'zh', '/workshop/zh?query=snow'],
  ['/workshop/packages/x', 'zh', '/workshop/zh/packages/x'],
  ['/workshops', 'zh', '/zh/workshops'],
  ['#comments', 'zh', '#comments'],
  ['//cdn.example/x', 'zh', '//cdn.example/x'],
  ['https://discord.example/invite', 'zh', 'https://discord.example/invite'],
  ['mailto:team@daoyuan.example', 'zh', 'mailto:team@daoyuan.example'],
] as const)('links to %s in %s as %s', (href, locale, expected) => {
  expect(localizedHref(href, locale)).toBe(expected);
});

it('lists a page in a sitemap once per language, each entry naming every language address', () => {
  const languages = {
    en: 'https://daoyuan.example/workshop/packages/x',
    zh: 'https://daoyuan.example/workshop/zh/packages/x',
    'x-default': 'https://daoyuan.example/workshop/packages/x',
  };
  expect(localizedSitemapEntries('https://daoyuan.example', '/workshop/packages/x', { priority: 0.6 }, '/workshop')).toEqual([
    { url: languages.en, priority: 0.6, alternates: { languages } },
    { url: languages.zh, priority: 0.6, alternates: { languages } },
  ]);
});

it('names the page locale as canonical and every locale as an hreflang alternate with English as x-default', () => {
  expect(localeAlternates('/v54/characters/Lin', 'zh')).toEqual({
    canonical: '/zh/v54/characters/Lin',
    languages: { en: '/v54/characters/Lin', zh: '/zh/v54/characters/Lin', 'x-default': '/v54/characters/Lin' },
  });
  expect(localeAlternates('/workshop/zh/packages/x', 'en', '/workshop')).toEqual({
    canonical: '/workshop/packages/x',
    languages: { en: '/workshop/packages/x', zh: '/workshop/zh/packages/x', 'x-default': '/workshop/packages/x' },
  });
});

it.each([
  ['en', 'en_US', ['zh_CN']],
  ['zh', 'zh_CN', ['en_US']],
] as const)('describes a %s page to Open Graph as %s with the other locales as alternates', (locale, ogLocale, alternates) => {
  expect(openGraphLocale(locale)).toEqual({ locale: ogLocale, alternateLocale: alternates });
});
