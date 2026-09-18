/**
 * 目录栅格的列数与列宽。瀑布流与骨架必须走同一套变量与公式:骨架在同一个叠层容器里
 * 量自己的盒子,算出的列数就是瀑布流将要使用的列数——否则"预演首屏"不成立。
 */
export type DirectoryGridGeometry = {
  columns: number;
  columnWidth: number;
  /** 列间距(CSS `column-gap`)。 */
  gap: number;
  /** 卡片正文(标题 + 摘要行)的估算高度,瀑布流的估高与骨架的带宽估算共用。 */
  textHeight: number;
};

const DEFAULT_GAP_PX = 12;
const DEFAULT_CARD_MIN_REM = 15;
const DEFAULT_ROOT_FONT_SIZE_PX = 16;
const CARD_TEXT_HEIGHT_REM = 8;

/** 从元素自身算出的几何读取列数与列宽;`width` 由调用方量取(瀑布流在隐藏时不量)。 */
export function readDirectoryGridGeometry(element: HTMLElement, width: number): DirectoryGridGeometry {
  const style = getComputedStyle(element);
  const gap = Number.parseFloat(style.columnGap) || DEFAULT_GAP_PX;
  const rootFontSize = Number.parseFloat(getComputedStyle(document.documentElement).fontSize)
    || DEFAULT_ROOT_FONT_SIZE_PX;
  const minimumWidth = (Number.parseFloat(style.getPropertyValue('--directory-card-min'))
    || DEFAULT_CARD_MIN_REM) * rootFontSize;
  const fixedColumns = Number.parseInt(style.getPropertyValue('--directory-columns'), 10);
  const columns = fixedColumns > 0
    ? fixedColumns
    : Math.max(1, Math.floor((width + gap) / (minimumWidth + gap)));

  return {
    columns,
    columnWidth: (width - gap * (columns - 1)) / columns,
    gap,
    textHeight: rootFontSize * CARD_TEXT_HEIGHT_REM,
  };
}
