import { WORKSHOP_PACKAGE_TAG_IDS, type WorkshopPackageTagId } from '@daoyuan/domain/dymod/package-tags';
import { describe, expect, it } from 'vitest';

import { orderWorkshopPackageTags } from './package-tags';

/** Every subset of the tag catalog, by bitmask. */
const subsets = Array.from({ length: 2 ** WORKSHOP_PACKAGE_TAG_IDS.length }, (_, mask) => (
  WORKSHOP_PACKAGE_TAG_IDS.filter((_, bit) => (mask & (1 << bit)) !== 0)
));

describe('Workshop package tag order', () => {
  it('for every tag set in any order and with repeats, lists each tag once in catalog order', () => {
    for (const subset of subsets) {
      const inputs: WorkshopPackageTagId[][] = [subset, [...subset].reverse(), [...subset, ...subset.slice(1), ...subset]];
      for (const input of inputs) {
        const ordered = orderWorkshopPackageTags(input);
        expect(ordered, input.join(',')).toEqual(subset);
        expect(orderWorkshopPackageTags(ordered)).toEqual(ordered);
      }
    }
  });
});
