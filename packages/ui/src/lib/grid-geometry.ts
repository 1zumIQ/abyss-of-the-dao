/** Single source of grid columns and widths. Wiki gallery and Workshop masonry use the same arithmetic but different CSS variables. Keep geometry decisions here and variable reads in each app, so skeleton columns match the rendered grid. */
export type GridGeometry = {
  columns: number;
  columnWidth: number;
};

export function resolveGridGeometry({
  width,
  cardMinPx,
  gapPx,
  fixedColumns,
  maxColumns,
}: {
  width: number;
  /** Minimum card width in pixels; callers convert rem values from CSS. */
  cardMinPx: number;
  /** Gap between columns in pixels. */
  gapPx: number;
  /** Fixed column count, such as at mobile breakpoints; a positive value bypasses adaptive division. */
  fixedColumns?: number;
  /** Most adaptive columns; wider frames widen the cards instead of adding a column. */
  maxColumns?: number;
}): GridGeometry {
  const adaptive = Math.max(1, Math.floor((width + gapPx) / (cardMinPx + gapPx)));
  const columns = fixedColumns && fixedColumns > 0
    ? Math.floor(fixedColumns)
    : maxColumns && maxColumns > 0 ? Math.min(adaptive, Math.floor(maxColumns)) : adaptive;

  return {
    columns,
    columnWidth: (width - gapPx * (columns - 1)) / columns,
  };
}
