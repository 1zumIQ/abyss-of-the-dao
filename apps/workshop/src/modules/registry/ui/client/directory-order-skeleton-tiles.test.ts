import { describe, expect, it } from 'vitest';

import type { DirectoryGridGeometry } from './directory-grid-geometry';
import { resolveDirectorySkeletonTiles } from './directory-order-skeleton-tiles';

/** 1440px 宽、5 列的桌面容器(masonry.css 默认 `--directory-card-min: 15rem`、gap 12px)。 */
function desktopGeometry(): DirectoryGridGeometry {
  return { columns: 5, columnWidth: 276, gap: 12, textHeight: 128 };
}

describe('directory skeleton tiles', () => {
  it('covers the first screen with whole rows plus one band of margin', () => {
    // 行高 = 276 × 2:3 + 128 = 542;900px 要 2 行,加一条余量 = 3 行 × 5 列。
    expect(resolveDirectorySkeletonTiles({
      geometry: desktopGeometry(),
      firstScreenHeightPx: 900,
      itemCount: 120,
    })).toBe(15);

    // 2400px 高:5 行 + 余量 = 6 行。
    expect(resolveDirectorySkeletonTiles({
      geometry: desktopGeometry(),
      firstScreenHeightPx: 2_400,
      itemCount: 120,
    })).toBe(30);
  });

  it('scales with the column count instead of a fixed tile budget', () => {
    const narrow: DirectoryGridGeometry = { columns: 2, columnWidth: 190, gap: 10, textHeight: 128 };

    // 移动端 390×844:行高 = 190 × 2:3 + 128 = 413;3 行 + 余量 = 4 行 × 2 列。
    expect(resolveDirectorySkeletonTiles({
      geometry: narrow,
      firstScreenHeightPx: 844,
      itemCount: 120,
    })).toBe(8);
  });

  it('covers the first screen for every viewport it is given', () => {
    const geometry = desktopGeometry();
    const rowHeight = geometry.columnWidth * 1.5 + geometry.textHeight;

    for (const firstScreenHeightPx of [320, 640, 844, 900, 1_080, 1_440, 2_400]) {
      const tiles = resolveDirectorySkeletonTiles({
        geometry,
        firstScreenHeightPx,
        itemCount: 1_000,
      });
      const coveredHeight = Math.ceil(tiles / geometry.columns) * rowHeight;
      expect(coveredHeight, `first screen ${firstScreenHeightPx}px`).toBeGreaterThanOrEqual(firstScreenHeightPx);
    }
  });

  it('never sketches more cards than the directory holds', () => {
    expect(resolveDirectorySkeletonTiles({
      geometry: desktopGeometry(),
      firstScreenHeightPx: 2_400,
      itemCount: 4,
    })).toBe(4);

    expect(resolveDirectorySkeletonTiles({
      geometry: desktopGeometry(),
      firstScreenHeightPx: 2_400,
      itemCount: 0,
    })).toBe(0);
  });

  it('still produces one row when the first screen is not visible', () => {
    expect(resolveDirectorySkeletonTiles({
      geometry: desktopGeometry(),
      firstScreenHeightPx: 0,
      itemCount: 120,
    })).toBe(5);
  });
});
