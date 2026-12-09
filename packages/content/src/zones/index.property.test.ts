import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { ZONE_PATHS, zoneOfPathname } from './index';

const ZONES = Object.keys(ZONE_PATHS) as (keyof typeof ZONE_PATHS)[];
const PREFIXES = ZONES.flatMap((zone) => [ZONE_PATHS[zone].basePath, ZONE_PATHS[zone].assetPrefix].map((prefix) => ({ zone, prefix })));

/** The zone whose prefix is a leading run of the path's segments: a segment-wise reading of "at or below". */
function owner(pathname: string): string | null {
  const segments = pathname.split('/');
  const found = PREFIXES.find(({ prefix }) => {
    const own = prefix.split('/');
    return own.every((segment, index) => segments[index] === segment);
  });
  return found?.zone ?? null;
}

const SUFFIXES = ['', '/', '/x', '/x/y', '//', 'x', 's', '-static', '-static/x', '.js', '%2F', '?', '/..'];

describe('zone URL space', () => {
  it('for every zone prefix and suffix, gives a path to the zone exactly when it is at or below the prefix', () => {
    for (const { prefix } of PREFIXES) {
      for (const suffix of SUFFIXES) {
        const pathname = `${prefix}${suffix}`;
        expect({ pathname, zone: zoneOfPathname(pathname) }).toEqual({ pathname, zone: owner(pathname) });
      }
    }
  });

  it('gives any other path to the zone whose prefix leads its segments, or to the Wiki', () => {
    const segmentArb = fc.oneof(
      fc.constantFrom('', 'workshop', 'scripts', 'workshop-static', 'scripts-static', 'Workshop', 'workshops', 'characters'),
      fc.string({ maxLength: 4 }),
    );
    fc.assert(
      fc.property(fc.array(segmentArb, { maxLength: 4 }), (segments) => {
        const pathname = `/${segments.join('/')}`;
        expect(zoneOfPathname(pathname)).toBe(owner(pathname));
      }),
      { numRuns: 300, seed: 20261240 },
    );
  });
});
