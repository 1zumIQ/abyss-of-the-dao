import { describe, expect, it } from 'vitest';

import { resolveLocalPreviewEntryPageSize } from './local-preview-inspector-pagination';

describe('resolveLocalPreviewEntryPageSize', () => {
  it('uses spare capacity only when the measured page is full', () => {
    const currentPageSize = 4;
    const totalEntryCount = currentPageSize + 1;

    const expandedPageSize = resolveLocalPreviewEntryPageSize({
      currentPageSize,
      visibleEntryCount: currentPageSize,
      totalEntryCount,
      capacityDelta: 2,
    });
    expect(expandedPageSize).toBeGreaterThan(currentPageSize);
    expect(expandedPageSize).toBeLessThanOrEqual(totalEntryCount);
    expect(resolveLocalPreviewEntryPageSize({
      currentPageSize,
      visibleEntryCount: 1,
      totalEntryCount,
      capacityDelta: 2,
    })).toBe(currentPageSize);
  });

  it('still reduces a partial page when measured content would be clipped', () => {
    const currentPageSize = 4;

    expect(resolveLocalPreviewEntryPageSize({
      currentPageSize,
      visibleEntryCount: 1,
      totalEntryCount: 5,
      capacityDelta: -1,
    })).toBeLessThan(currentPageSize);
  });
});
