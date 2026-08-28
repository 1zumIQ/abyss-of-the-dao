import { describe, expect, it } from 'vitest';

import {
  WORKSHOP_PACKAGE_TAG_DEFINITIONS,
  WORKSHOP_PACKAGE_TAG_MAX_COUNT,
  orderWorkshopPackageTags,
  workshopPackageTagLabel,
  workshopPackageTagsSchema,
} from './package-tags';

describe('Workshop package tags', () => {
  it('derives the ordered presentation catalog from stable contract IDs', () => {
    expect(WORKSHOP_PACKAGE_TAG_DEFINITIONS).toEqual([
      { id: 'story', label: '剧情' },
      { id: 'character', label: '角色' },
      { id: 'gameplay', label: '玩法' },
      { id: 'utility', label: '工具' },
      { id: 'visual', label: '美化' },
      { id: 'other', label: '其它' },
    ]);
    expect(WORKSHOP_PACKAGE_TAG_MAX_COUNT).toBe(5);
    expect(workshopPackageTagLabel('visual')).toBe('美化');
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
