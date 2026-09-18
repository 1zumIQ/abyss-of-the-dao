import type { DirectoryGridGeometry } from './directory-grid-geometry';

/**
 * 最高一档预览媒体的高宽比(2:3 竖图),与 `.c-directory-order__tile-media` 的首档一致。
 * 骨架自己的每一行都含一张竖图,行高就由它决定,所以带宽按它估算。
 */
const TALLEST_PREVIEW_HEIGHT_RATIO = 3 / 2;
/** 首屏底部那一条通常只露出一半,补一条余量带,免得揭示时下面凭空长出一排。 */
const FIRST_SCREEN_MARGIN_ROWS = 1;

/**
 * 首屏要预演的瓦片数 = 列数 × 覆盖首屏所需的行数,再按目录里真实存在的条目数封顶。
 *
 * 骨架只预演读者看得见的那一屏;瀑布流挂载的窗口还含屏幕外的 overscan 带(滚动平滑
 * 机制),两者本就不该相等。列数/列宽与瀑布流同源(`readDirectoryGridGeometry`),
 * 因此"一屏几列、一列多高"与揭示后的真实栅格一致。
 */
export function resolveDirectorySkeletonTiles({
  geometry,
  firstScreenHeightPx,
  itemCount,
}: {
  geometry: DirectoryGridGeometry;
  /** 骨架从视口顶端算起的可见高度。 */
  firstScreenHeightPx: number;
  itemCount: number;
}): number {
  if (itemCount <= 0) return 0;
  const rowHeight = Math.max(
    1,
    geometry.columnWidth * TALLEST_PREVIEW_HEIGHT_RATIO + geometry.textHeight,
  );
  const rows = Math.ceil(Math.max(0, firstScreenHeightPx) / rowHeight) + FIRST_SCREEN_MARGIN_ROWS;

  return Math.max(1, Math.min(itemCount, geometry.columns * rows));
}
