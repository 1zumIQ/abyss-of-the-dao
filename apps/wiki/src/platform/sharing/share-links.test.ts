import { describe, expect, it } from 'vitest';
import type { Locale } from '@daoyuan/i18n/core';
import { resolveWikiShareSubject, sharerLocale } from './share-links';

describe('resolveWikiShareSubject', () => {
  it('names the catalog character of a normalized published version', async () => {
    await expect(resolveWikiShareSubject({ name: '林若悠', version: 'V51' }))
      .resolves.toEqual({ name: '林若悠', version: 'v51' });
  });

  it('reports missing characters and rejects unpublished versions', async () => {
    await expect(resolveWikiShareSubject({ name: '不存在的角色', version: 'v51' }))
      .resolves.toBeNull();
    await expect(resolveWikiShareSubject({ name: '林若悠', version: 'latest' }))
      .rejects.toThrow();
  });
});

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
});
