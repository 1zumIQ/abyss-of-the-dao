import { describe, expect, it } from 'vitest';

import {
  WORKSHOP_PACKAGE_TAG_DEFINITIONS,
  orderWorkshopPackageTags,
} from './package-tags';
import {
  WORKSHOP_PACKAGE_TAG_MAX_COUNT,
  workshopPackageTagsSchema,
} from '@daoyuan/domain/dymod/package-tags';

describe('Workshop package tags', () => {
  it('keeps stable ordered tag identifiers and the selection cap', () => {
    expect(WORKSHOP_PACKAGE_TAG_DEFINITIONS.map(({ id }) => id)).toEqual([
      'story',
      'character',
      'gameplay',
      'utility',
      'visual',
      'other',
    ]);
    expect(WORKSHOP_PACKAGE_TAG_MAX_COUNT).toBe(5);
  });

  it('accepts only unique bounded tags in catalog order', () => {
    expect(workshopPackageTagsSchema.parse([])).toEqual([]);
    expect(workshopPackageTagsSchema.parse([
      'story',
      'character',
      'gameplay',
      'utility',
      'visual',
    ])).toEqual(['story', 'character', 'gameplay', 'utility', 'visual']);

    for (const tags of [
      ['unknown'],
      ['story', 'story'],
      ['character', 'story'],
      ['story', 'character', 'gameplay', 'utility', 'visual', 'other'],
    ]) {
      expect(workshopPackageTagsSchema.safeParse(tags).success).toBe(false);
    }
  });

  it('orders UI selections from the catalog without preserving click order', () => {
    expect(orderWorkshopPackageTags(['other', 'story', 'visual'])).toEqual([
      'story',
      'visual',
      'other',
    ]);
  });
});
