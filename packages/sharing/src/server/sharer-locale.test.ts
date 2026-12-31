import { describe, expect, it } from 'vitest';
import type { Locale } from '@daoyuan/i18n/core';
import { sharerLocale } from './sharer-locale';

describe('sharerLocale', () => {
  const cases: Array<[string, Record<string, string>, Locale]> = [
    ['a Chinese page address', { referer: 'https://wiki.example/zh/v54/characters/x' }, 'zh'],
    ['an English page with a saved Chinese preference', {
      referer: 'https://wiki.example/v54',
      cookie: 'daoyuan.locale=zh',
    }, 'zh'],
    ['a Chinese page address over an English preference', {
      referer: 'https://wiki.example/zh/v54',
      cookie: 'daoyuan.locale=en',
    }, 'zh'],
    ['the browser language without a page address', { 'accept-language': 'zh-CN,zh;q=0.9' }, 'zh'],
    ['an unprefixed page without a preference', { referer: 'https://wiki.example/v54' }, 'en'],
    ['a malformed page address', { referer: 'not a url' }, 'en'],
  ];

  it.each(cases)('reads %s', (_case, headers, locale) => {
    expect(sharerLocale(new Headers(headers))).toBe(locale);
  });

  it('reads the prefix after the base path of an App that has one', () => {
    const headers = new Headers({ referer: 'https://wiki.example/workshop/zh/packages/x', cookie: 'daoyuan.locale=en' });
    expect(sharerLocale(headers, '/workshop')).toBe('zh');
  });
});
