import { resolveGridGeometry } from '@daoyuan/ui/grid-geometry';

/** Static first window before the masonry or skeleton has measurable geometry. */
export const INITIAL_VISIBLE_ITEMS = 12;

/**
 * Masonry and skeleton share column variables and geometry formulas, measured in the same overlay container. The
 * shared grid-geometry primitive owns arithmetic; this module owns directory CSS vocabulary.
 */
export type DirectoryGridGeometry = {
  columns: number;
  columnWidth: number;
  /** Column gap in CSS. */
  gap: number;
  /** Estimated title/summary body height shared by masonry and skeleton coverage. */
  textHeight: number;
};

const DEFAULT_GAP_PX = 16;
const DEFAULT_CARD_MIN_REM = 14;
const DEFAULT_ROOT_FONT_SIZE_PX = 16;
const CARD_TEXT_HEIGHT_REM = 8;

/** Derive columns and widths from the element's geometry. Callers measure width; hidden masonry is not measured. */
export function readDirectoryGridGeometry(element: HTMLElement, width: number): DirectoryGridGeometry {
  const style = getComputedStyle(element);
  const gap = Number.parseFloat(style.columnGap) || DEFAULT_GAP_PX;
  const rootFontSize = Number.parseFloat(getComputedStyle(document.documentElement).fontSize)
    || DEFAULT_ROOT_FONT_SIZE_PX;
  const minimumWidth = (Number.parseFloat(style.getPropertyValue('--directory-card-min'))
    || DEFAULT_CARD_MIN_REM) * rootFontSize;
  const fixedColumns = Number.parseInt(style.getPropertyValue('--directory-columns'), 10);
  const maxColumns = Number.parseInt(style.getPropertyValue('--directory-max-columns'), 10);
  const { columns, columnWidth } = resolveGridGeometry({
    width,
    cardMinPx: minimumWidth,
    gapPx: gap,
    fixedColumns,
    maxColumns,
  });

  return {
    columns,
    columnWidth,
    gap,
    textHeight: rootFontSize * CARD_TEXT_HEIGHT_REM,
  };
}
