/**
 * 首屏要预演的瓦片数。
 *
 * 行数的除数是**实测的最矮一张瓦片**:一行的高度至少等于它里面最高的那张,因此不会低于
 * 整个骨架里最矮的一张——这个除数必然不超过任何一行的行距,`ceil(首屏 / 除数) + 1` 行
 * 必定盖满首屏(宁可多铺一两行,也不让揭示时首屏下方凭空长出内容)。高度取自真实渲染,
 * 不复述 CSS 里的预览比例与间距,所以 CSS 改了也不会悄悄失效。
 */
const FIRST_SCREEN_MARGIN_ROWS = 1;

export function resolveDirectorySkeletonTiles({
  columns,
  firstScreenHeightPx,
  itemCount,
  minTileHeightPx,
}: {
  columns: number;
  /** 骨架从视口顶端算起的可见高度。 */
  firstScreenHeightPx: number;
  /** 目录里可展示的条目数:封顶用,小结果集不该被骨架铺长。 */
  itemCount: number;
  /** 当前已渲染瓦片里最矮的一张(见上)。 */
  minTileHeightPx: number;
}): number {
  if (itemCount <= 0) return 0;
  const rows = Math.ceil(Math.max(0, firstScreenHeightPx) / Math.max(1, minTileHeightPx))
    + FIRST_SCREEN_MARGIN_ROWS;

  return Math.max(1, Math.min(itemCount, columns * rows));
}
