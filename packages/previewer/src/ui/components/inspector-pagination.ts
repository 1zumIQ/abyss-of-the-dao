/**
 * Apply measured capacity changes. Only full pages can expand, while partial pages may shrink; this avoids
 * final-page oscillation and clipping after the viewport shortens.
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
    // Ignore last-page slack when expanding, because capacity changes also change that remainder.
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
