import { describe, expect, it } from 'vitest';
import {
  characterOgImagePath,
  localizedOgImagePath,
  ogImagePath,
  parseOgImagePath,
  storedShareOgImagePath,
  type OgPathSubject,
} from './og-url';

const ENTRY_UUID = '0198f2a0-0000-7000-8000-000000000001';
const ENTRY_ID = `workshop:${ENTRY_UUID}`;

describe('social image URLs', () => {
  it.each<[OgPathSubject, string]>([
    [{ kind: 'site', site: 'wiki' }, '/api/og/wiki'],
    [{ kind: 'site', site: 'workshop' }, '/api/og/workshop'],
    [{ kind: 'wiki-entry', entryKind: 'character', entryId: ENTRY_ID }, `/api/og/wiki/workshop/characters/${ENTRY_UUID}`],
    [{ kind: 'wiki-entry', entryKind: 'lore', entryId: ENTRY_ID }, `/api/og/wiki/workshop/lore/${ENTRY_UUID}`],
    [{ kind: 'package', packageId: 'dlc:daoyuan.snow' }, '/api/og/workshop/packages/dlc%3Adaoyuan.snow'],
    [{ kind: 'release', packageId: 'dlc:daoyuan.snow', version: '1.2.0' }, '/api/og/workshop/packages/dlc%3Adaoyuan.snow/releases/1.2.0'],
  ])('reads %o back from the path it names', (subject, path) => {
    expect(ogImagePath(subject)).toBe(path);
    expect(parseOgImagePath(path)).toEqual(subject);
    expect(new URL(localizedOgImagePath(path, 'zh'), 'https://example.test')).toMatchObject({ pathname: path, search: '?lang=zh' });
  });

  it.each(['/api/og', '/api/og/'])('leaves %s to its query', (path) => {
    expect(parseOgImagePath(path)).toBe('query');
  });

  it.each([
    '/api/ogre',
    '/api/og/wiki/',
    '/api/og/wiki/workshop',
    '/api/og/wiki/workshop/characters/not-an-entry',
    `/api/og/wiki/workshop/characters/${ENTRY_UUID}/more`,
    '/api/og/workshop/packages/',
    '/api/og/workshop/packages/%64lc%3Adaoyuan.snow',
    '/api/og/workshop/packages/dlc%3Adaoyuan.snow/',
    '/api/og/workshop/packages/dlc%3Adaoyuan.snow/releases',
    '/api/og/workshop/packages/dlc%3Adaoyuan.snow/releases/latest',
    '/api/og/workshop/packages/dlc%3Adaoyuan.snow/releases/1.2.0/more',
  ])('names no image at %s', (path) => {
    expect(parseOgImagePath(path)).toBeNull();
  });

  it.each([
    [storedShareOgImagePath('frag123xyz'), 'zh', '/api/og?share=frag123xyz&lang=zh'],
    [storedShareOgImagePath(null), 'en', '/api/og?expired=1&lang=en'],
    [
      characterOgImagePath({ name: '林若悠', version: 'v49', message: 'A+B', fragment: 'C++ A+B' }),
      'zh',
      '/api/og?name=%E6%9E%97%E8%8B%A5%E6%82%A0&version=v49&message=A%2BB&fragment=C%2B%2B+A%2BB&lang=zh',
    ],
    [
      characterOgImagePath({ name: '卡斯蒂利亚·哈布斯堡', version: 'v51' }),
      'en',
      `/api/og?name=${encodeURIComponent('卡斯蒂利亚·哈布斯堡')}&version=v51&lang=en`,
    ],
  ] as const)('keeps the published query form %s', (path, locale, localized) => {
    expect(localizedOgImagePath(path, locale)).toBe(localized);
  });
});
