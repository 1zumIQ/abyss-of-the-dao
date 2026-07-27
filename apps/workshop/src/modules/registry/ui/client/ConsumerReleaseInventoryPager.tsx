'use client';

export function ConsumerReleaseInventoryPager({
  currentEnd,
  nextOffset,
  onNext,
  onPrevious,
  pending,
  previousAvailable,
  totalCount,
}: Readonly<{
  currentEnd: number;
  nextOffset: number | null;
  onNext(): void;
  onPrevious(): void;
  pending: boolean;
  previousAvailable: boolean;
  totalCount: number;
}>) {
  if (!previousAvailable && nextOffset === null) return null;
  return (
    <div className="c-pub-content-pager" aria-label="清单分页">
      <span>已显示至 {currentEnd} / {totalCount}</span>
      <div>
        <button
          className="c-button c-button--ghost c-button--sm"
          type="button"
          disabled={!previousAvailable || pending}
          onClick={onPrevious}
        >
          上一页
        </button>
        <button
          className="c-button c-button--ghost c-button--sm"
          type="button"
          disabled={nextOffset === null || pending}
          onClick={onNext}
        >
          下一页
        </button>
      </div>
    </div>
  );
}
