/**
 * 应用一次测得的页容量变化。只有完整页可以扩容，部分页仍允许缩容，
 * 从而同时避免末页反馈振荡和视口变矮后的内容裁剪。
 */
export function resolveLocalPreviewEntryPageSize({
  currentPageSize,
  visibleEntryCount,
  totalEntryCount,
  capacityDelta,
}: Readonly<{
  currentPageSize: number;
  visibleEntryCount: number;
  totalEntryCount: number;
  capacityDelta: number;
}>): number {
  if (capacityDelta > 0) {
    // 末页余量不参与扩容，避免页容量变化反过来改变末页余数。
    if (visibleEntryCount !== currentPageSize) return currentPageSize;
    return Math.min(
      currentPageSize + capacityDelta,
      Math.max(totalEntryCount, 1),
    );
  }
  if (capacityDelta < 0) {
    return Math.max(1, currentPageSize + capacityDelta);
  }
  return currentPageSize;
}
