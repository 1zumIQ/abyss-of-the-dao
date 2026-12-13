import { describe, expect, it } from 'vitest';

import { resolveDirectorySkeletonTiles } from './order-skeleton-tiles';

/** At 1440px with five columns, the shortest 4:3 preview is 276.2px wide and about 251px high. */
const DESKTOP = { columns: 5, minTileHeightPx: 251 };

describe('directory skeleton tiles', () => {
  it('counts rows against the shortest tile so the first screen is covered', () => {
    // A 674px initial area (900 high, skeleton at 226) needs three 251px rows plus one buffer row: 4 x 5 tiles.
    expect(resolveDirectorySkeletonTiles({
      ...DESKTOP,
      firstScreenHeightPx: 674,
      itemCount: 120,
    })).toBe(20);

    // A 2174px initial area needs nine rows plus a buffer, totaling ten.
    expect(resolveDirectorySkeletonTiles({
      ...DESKTOP,
      firstScreenHeightPx: 2_174,
      itemCount: 120,
    })).toBe(50);
  });

  it('scales with the column count instead of a fixed tile budget', () => {
    // At 390x844, two 190px columns have a shortest tile around 186.5px; a 618px area needs four rows plus one buffer.
    expect(resolveDirectorySkeletonTiles({
      columns: 2,
      minTileHeightPx: 186.5,
      firstScreenHeightPx: 618,
      itemCount: 120,
    })).toBe(10);
  });

  it('never sketches more cards than the directory holds', () => {
    expect(resolveDirectorySkeletonTiles({
      ...DESKTOP,
      firstScreenHeightPx: 2_174,
      itemCount: 4,
    })).toBe(4);

    expect(resolveDirectorySkeletonTiles({
      ...DESKTOP,
      firstScreenHeightPx: 2_174,
      itemCount: 0,
    })).toBe(0);
  });

  it('still produces one row when the first screen is not visible', () => {
    expect(resolveDirectorySkeletonTiles({
      ...DESKTOP,
      firstScreenHeightPx: 0,
      itemCount: 120,
    })).toBe(5);
  });
});
