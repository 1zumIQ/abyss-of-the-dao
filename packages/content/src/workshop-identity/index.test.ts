import { describe, expect, it } from 'vitest';

import { decodeCanonicalWorkshopRouteSegment, workshopPackagePagePath } from './index';
import { zoneOfPathname } from '@daoyuan/content/zones';

const dlcPackageId = 'dlc:daoyuan.template_character';
const modPackageId = `mod:pub_v1_${'a'.repeat(32)}.snow`;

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
