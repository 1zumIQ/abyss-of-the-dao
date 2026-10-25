/**
 * Compute initial skeleton rows using the shortest measured tile as a safe lower bound on row height.
 * ceil(viewport / height) + 1 rows cover the viewport. Use real dimensions instead of duplicating CSS ratios and
 * spacing.
 */
const FIRST_SCREEN_MARGIN_ROWS = 1;

export function resolveDirectorySkeletonTiles({
  columns,
  firstScreenHeightPx,
  itemCount,
  minTileHeightPx,
}: {
  columns: number;
  /** Visible skeleton height measured from the viewport top. */
  firstScreenHeightPx: number;
  /** Visible directory item count caps skeleton length for small results. */
  itemCount: number;
  /** Shortest currently rendered tile, as described above. */
  minTileHeightPx: number;
}): number {
  if (itemCount <= 0) return 0;
  const rows = Math.ceil(Math.max(0, firstScreenHeightPx) / Math.max(1, minTileHeightPx))
    + FIRST_SCREEN_MARGIN_ROWS;

  return Math.max(1, Math.min(itemCount, columns * rows));
}
