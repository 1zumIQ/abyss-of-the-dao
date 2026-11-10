import { expect, it } from 'vitest';
import { publicPathname, requestLocale } from '@daoyuan/i18n/routing';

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
