import { describe, expect, it } from 'vitest';

import {
  isWorkshopEntryPath,
  parseWorkshopEntrySegment,
  WORKSHOP_LIST_PACKAGE_PARAM,
  workshopEntryEditionPath,
  workshopEntryEmbedPath,
  workshopEntryPath,
  workshopListPath,
  workshopListPathOfPackage,
} from '@daoyuan/content/wiki-dataset/routes';
import { ZONE_PATHS, zoneOfPathname } from '@daoyuan/content/zones';

const dlcPackageId = 'dlc:daoyuan.template_character';
const modPackageId = `mod:pub_v1_${'0123456789abcdef'.repeat(2)}.sky_city`;
const entryUuid = '0198c0de-0000-7000-8000-000000000001';

describe('Workshop Wiki routes', () => {
  it('lists every Workshop entry of a kind under one path per kind', () => {
    expect(workshopListPath('character')).toBe('/characters/workshop');
    expect(workshopListPath('lore')).toBe('/lore/workshop');
  });

  it.each([dlcPackageId, modPackageId])('preselects the package %s with one encoded query parameter', (packageId) => {
    const url = new URL(workshopListPathOfPackage('character', packageId), 'https://dao.example.com');
    expect(url.pathname).toBe('/characters/workshop');
    expect([...url.searchParams]).toEqual([[WORKSHOP_LIST_PACKAGE_PARAM, packageId]]);
    expect(workshopListPathOfPackage('lore', dlcPackageId)).toBe('/lore/workshop?package=dlc%3Adaoyuan.template_character');
  });

  it('addresses Workshop entries by their bare UUID below their list', () => {
    const entryId = `workshop:${entryUuid}`;
    expect(workshopEntryPath('character', entryId)).toBe(`/characters/workshop/${entryUuid}`);
    expect(workshopEntryPath('lore', entryId)).toBe(`/lore/workshop/${entryUuid}`);
    expect(parseWorkshopEntrySegment(entryUuid)).toBe(entryId);
    expect(isWorkshopEntryPath(`/characters/workshop/${entryUuid}`)).toBe(true);
    expect(isWorkshopEntryPath(`/lore/workshop/${entryUuid}`)).toBe(true);
    expect(isWorkshopEntryPath('/characters/workshop')).toBe(false);
    expect(isWorkshopEntryPath(`/v55/characters/${entryUuid}`)).toBe(false);
    expect(() => workshopEntryPath('character', 'wiki:42')).toThrow(RangeError);
  });

  it('embeds a detail route under the Wiki embed prefix', () => {
    const entryId = `workshop:${entryUuid}`;
    expect(workshopEntryEmbedPath('character', entryId)).toBe(`/embed/characters/workshop/${entryUuid}`);
    expect(workshopEntryEmbedPath('lore', entryId)).toBe(`/embed/lore/workshop/${entryUuid}`);
    expect(() => workshopEntryEmbedPath('lore', entryUuid)).toThrow(RangeError);
  });

  it.each([entryUuid.toUpperCase(), `workshop:${entryUuid}`, '42', `${entryUuid}x`])(
    'rejects the entry segment %j',
    (segment) => {
      expect(parseWorkshopEntrySegment(segment)).toBeNull();
    },
  );

  it('never produces a route in another zone', () => {
    const paths = [
      workshopListPath('character'),
      workshopListPath('lore'),
      workshopListPathOfPackage('character', modPackageId),
      workshopEntryPath('character', `workshop:${entryUuid}`),
      workshopEntryPath('lore', `workshop:${entryUuid}`),
      workshopEntryEmbedPath('lore', `workshop:${entryUuid}`),
      workshopEntryEditionPath('character', `workshop:${entryUuid}`, '1.2.0'),
    ];
    for (const path of paths) {
      const { pathname } = new URL(path, 'https://dao.example.com');
      expect(zoneOfPathname(pathname)).toBeNull();
      // The Workshop Worker's routes claim every path that begins with its base path.
      expect(pathname.startsWith(ZONE_PATHS.workshop.basePath)).toBe(false);
    }
  });
});
