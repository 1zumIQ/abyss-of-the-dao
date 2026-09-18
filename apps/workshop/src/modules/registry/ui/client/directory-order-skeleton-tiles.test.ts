import { describe, expect, it } from 'vitest';

import { resolveDirectorySkeletonTiles } from './directory-order-skeleton-tiles';

/** 1440px 宽、5 列:最矮的一档预览(4:3 横图,276.2px 宽)约 251px 高。 */
const DESKTOP = { columns: 5, minTileHeightPx: 251 };

describe('directory skeleton tiles', () => {
  it('counts rows against the shortest tile so the first screen is covered', () => {
    // 674px 首屏(900 高、骨架顶端 226)÷ 251 = 2.7 → 3 行,加一条余量 = 4 行 × 5 列。
    expect(resolveDirectorySkeletonTiles({
      ...DESKTOP,
      firstScreenHeightPx: 674,
      itemCount: 120,
    })).toBe(20);

    // 2174px 首屏:9 行 + 余量 = 10 行。
    expect(resolveDirectorySkeletonTiles({
      ...DESKTOP,
      firstScreenHeightPx: 2_174,
      itemCount: 120,
    })).toBe(50);
  });

  it('covers the first screen with whole rows for every viewport it is given', () => {
    for (const firstScreenHeightPx of [320, 640, 844, 900, 1_080, 1_440, 2_174, 3_524]) {
      const tiles = resolveDirectorySkeletonTiles({
        ...DESKTOP,
        firstScreenHeightPx,
        itemCount: 1_000,
      });
      // 每一行至少和除数的瓦片一样高,所以行数 × 除数就是覆盖高度的下界。
      const coveredHeight = Math.ceil(tiles / DESKTOP.columns) * DESKTOP.minTileHeightPx;
      expect(coveredHeight, `first screen ${firstScreenHeightPx}px`).toBeGreaterThanOrEqual(firstScreenHeightPx);
    }
  });

  it('scales with the column count instead of a fixed tile budget', () => {
    // 移动端 390×844:2 列,列宽 190 → 最矮一档(4:3)约 186.5px;首屏 618 → 4 行 + 余量 = 5 行。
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
