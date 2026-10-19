import { expect, it } from 'vitest';
import { publicPathname } from '@daoyuan/i18n/routing';

it('normalizes hidden locales without changing public paths or adjacent segments', () => {
  expect(publicPathname('/zh/v54')).toBe('/v54');
  expect(publicPathname('/v54')).toBe('/v54');
  expect(publicPathname('/en')).toBe('/');
  expect(publicPathname('/workshop/zh/configurations', '/workshop')).toBe('/workshop/configurations');
  expect(publicPathname('/workshop/en', '/workshop')).toBe('/workshop');
  expect(publicPathname('/english')).toBe('/english');
  expect(publicPathname('/workshops/zh', '/workshop')).toBe('/workshops/zh');
});
