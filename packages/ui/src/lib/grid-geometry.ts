/**
 * 网格列数与列宽的单一来源。wiki 的画廊栅格与 workshop 的目录瀑布流用同一套算术,
 * 只是各自的 CSS 变量词汇不同(见两侧的读取函数),因此把会漂移的判断留在这里,
 * 把读取留回各自 app:骨架与真实网格列数不一致时,首屏占位就不再是那个网格的预演。
 */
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
  /** 卡片最小宽度(px);CSS 里通常是 rem,由调用方换算。 */
  cardMinPx: number;
  /** 列间距(px)。 */
  gapPx: number;
  /** 固定列数(移动端断点等);给出且为正时不走自适应除法。 */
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
