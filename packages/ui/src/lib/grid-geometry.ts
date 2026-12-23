/** Single source of grid columns and widths. Wiki gallery and Workshop masonry use the same arithmetic but different CSS variables. Keep geometry decisions here and variable reads in each app, so skeleton columns match the rendered grid. */
/** Pixels per rem: the reader's root font size, or 16 on the server. */
export function getRootFontSize(): number {
  if (typeof window === 'undefined') return 16;
  return Number.parseFloat(window.getComputedStyle(document.documentElement).fontSize) || 16;
}

export type GridGeometry = {
  columns: number;
  columnWidth: number;
};

export function resolveGridGeometry({
  width,
  cardMinPx,
  gapPx,
  fixedColumns,
}: {
  width: number;
  /** Minimum card width in pixels; callers convert rem values from CSS. */
  cardMinPx: number;
  /** Gap between columns in pixels. */
  gapPx: number;
  /** Fixed column count, such as at mobile breakpoints; a positive value bypasses adaptive division. */
  fixedColumns?: number;
}): GridGeometry {
  const columns = fixedColumns && fixedColumns > 0
    ? Math.floor(fixedColumns)
    : Math.max(1, Math.floor((width + gapPx) / (cardMinPx + gapPx)));

  return {
    columns,
    columnWidth: (width - gapPx * (columns - 1)) / columns,
  };
}
