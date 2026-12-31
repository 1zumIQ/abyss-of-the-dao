import { describe, expect, it } from 'vitest';

import {
  isWorkshopEntryPath,
  isWorkshopWikiPath,
  parseBuiltinDetailPath,
  parseWorkshopEntrySegment,
  readLegacyWorkshopPath,
  WORKSHOP_LIST_PACKAGE_PARAM,
  workshopEntryEditionPath,
  workshopEntryEmbedPath,
  workshopEntryPath,
  workshopListPath,
  workshopListPathOfPackage,
  workshopRouteKindOfPath,
} from '@daoyuan/content/wiki-dataset/routes';
import { ZONE_PATHS, zoneOfPathname } from '@daoyuan/content/zones';

const dlcPackageId = 'dlc:daoyuan.template_character';
const modPackageId = `mod:pub_v1_${'0123456789abcdef'.repeat(2)}.sky_city`;
const entryUuid = '0198c0de-0000-7000-8000-000000000001';

describe('Workshop Wiki routes', () => {
  it('lists every Workshop entry of a kind under one path per kind', () => {
    expect(workshopListPath('character')).toBe('/vws/characters');
    expect(workshopListPath('lore')).toBe('/vws/lore');
  });

  it.each([dlcPackageId, modPackageId])('preselects the package %s with one encoded query parameter', (packageId) => {
    const url = new URL(workshopListPathOfPackage('character', packageId), 'https://dao.example.com');
    expect(url.pathname).toBe('/vws/characters');
    expect([...url.searchParams]).toEqual([[WORKSHOP_LIST_PACKAGE_PARAM, packageId]]);
    expect(workshopListPathOfPackage('lore', dlcPackageId)).toBe('/vws/lore?package=dlc%3Adaoyuan.template_character');
  });

  it('addresses Workshop entries by their bare UUID below their list', () => {
    const entryId = `workshop:${entryUuid}`;
    expect(workshopEntryPath('character', entryId)).toBe(`/vws/characters/${entryUuid}`);
    expect(workshopEntryPath('lore', entryId)).toBe(`/vws/lore/${entryUuid}`);
    expect(parseWorkshopEntrySegment(entryUuid)).toBe(entryId);
    expect(isWorkshopEntryPath(`/vws/characters/${entryUuid}`)).toBe(true);
    expect(isWorkshopEntryPath(`/vws/lore/${entryUuid}`)).toBe(true);
    expect(isWorkshopEntryPath('/vws/characters')).toBe(false);
    expect(isWorkshopEntryPath(`/v55/characters/${entryUuid}`)).toBe(false);
    expect(() => workshopEntryPath('character', 'wiki:42')).toThrow(RangeError);
  });

  it('embeds a detail route under the Wiki embed prefix', () => {
    const entryId = `workshop:${entryUuid}`;
    expect(workshopEntryEmbedPath('character', entryId)).toBe(`/embed/vws/characters/${entryUuid}`);
    expect(workshopEntryEmbedPath('lore', entryId)).toBe(`/embed/vws/lore/${entryUuid}`);
    expect(() => workshopEntryEmbedPath('lore', entryUuid)).toThrow(RangeError);
  });

  it.each([
    ['/characters/workshop', { transport: '', path: '/vws/characters' }],
    [`/lore/workshop/${entryUuid}`, { transport: '', path: `/vws/lore/${entryUuid}` }],
    [`/embed/characters/workshop/${entryUuid}`, { transport: '/embed', path: `/vws/characters/${entryUuid}` }],
    [`/modal/lore/workshop/${entryUuid}.rsc`, { transport: '/modal', path: `/vws/lore/${entryUuid}.rsc` }],
    [`/md/lore/workshop/${entryUuid}`, { transport: '/md', path: `/vws/lore/${entryUuid}` }],
  ])('reads the address %s published before /vws', (path, current) => {
    expect(readLegacyWorkshopPath(path)).toEqual(current);
  });

  it.each(['/vws/characters', '/characters', '/characters/workshops', '/v55/characters/workshop', '/fortunes/workshop'])(
    'reads no earlier Workshop address from %s',
    (path) => {
      expect(readLegacyWorkshopPath(path)).toBeNull();
    },
  );

  it('places the home and everything below it in the Workshop source, which is no version', () => {
    for (const path of ['/vws', '/vws/lore', `/vws/characters/${entryUuid}`]) expect(isWorkshopWikiPath(path)).toBe(true);
    for (const path of ['/vws2', '/v55', '/workshop']) expect(isWorkshopWikiPath(path)).toBe(false);
    expect(workshopRouteKindOfPath('/vws')).toBeNull();
    expect(parseBuiltinDetailPath(`/vws/characters/${entryUuid}`)).toBeNull();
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
