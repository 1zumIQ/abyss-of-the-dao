import { describe, expect, it } from 'vitest';

import {
  decodeCanonicalWorkshopRouteSegment,
  WORKSHOP_DLC_PACKAGE_ID_PATTERN,
  WORKSHOP_MOD_PACKAGE_ID_PATTERN,
  WORKSHOP_PACKAGE_TYPES,
  workshopPackagePagePath,
  workshopPackageTypeOf,
} from './index';
import { zoneOfPathname } from '@daoyuan/content/zones';

const dlcPackageId = 'dlc:daoyuan.template_character';
const modPackageId = `mod:pub_v1_${'a'.repeat(32)}.snow`;

describe('Workshop package types', () => {
  it('lists MOD before DLC and cannot be changed at runtime', () => {
    expect(WORKSHOP_PACKAGE_TYPES).toEqual(['mod', 'dlc']);
    expect(Object.isFrozen(WORKSHOP_PACKAGE_TYPES)).toBe(true);
  });

  it('names the type of every valid package ID by its namespace', () => {
    expect(WORKSHOP_DLC_PACKAGE_ID_PATTERN.test(dlcPackageId)).toBe(true);
    expect(WORKSHOP_MOD_PACKAGE_ID_PATTERN.test(modPackageId)).toBe(true);
    expect(workshopPackageTypeOf(dlcPackageId)).toBe('dlc');
    expect(workshopPackageTypeOf(modPackageId)).toBe('mod');
  });

  it('reads only the namespace and names no type for other values', () => {
    expect(workshopPackageTypeOf('dlc:')).toBe('dlc');
    expect(workshopPackageTypeOf('mod:not a name')).toBe('mod');
    for (const value of ['', 'daoyuan.core', 'dlc', 'DLC:daoyuan.x', ' mod:x', 'pub:x', 'mods:x']) {
      expect(workshopPackageTypeOf(value)).toBeUndefined();
    }
  });
});

describe('Workshop routes shared with the Wiki', () => {
  it('decodes exactly one canonical dynamic-route segment layer', () => {
    expect(decodeCanonicalWorkshopRouteSegment(modPackageId)).toBe(modPackageId);
    expect(decodeCanonicalWorkshopRouteSegment(
      encodeURIComponent(modPackageId),
    )).toBe(modPackageId);
    expect(decodeCanonicalWorkshopRouteSegment(
      encodeURIComponent(encodeURIComponent(modPackageId)),
    )).toBe(encodeURIComponent(modPackageId));
    expect(decodeCanonicalWorkshopRouteSegment(
      encodeURIComponent(modPackageId).replace('%3A', '%3a'),
    )).toBeNull();
    expect(decodeCanonicalWorkshopRouteSegment('%E0%A4%A')).toBeNull();
  });

  it('links to the Workshop package page with the same encoded package ID', () => {
    expect(workshopPackagePagePath(dlcPackageId)).toBe('/workshop/packages/dlc%3Adaoyuan.template_character');
    expect(workshopPackagePagePath(modPackageId)).toBe(`/workshop/packages/${encodeURIComponent(modPackageId)}`);
    expect(zoneOfPathname(workshopPackagePagePath(dlcPackageId))).toBe('workshop');
  });
});
