'use client';

export function ConsumerReleaseTextFragment({
  caption,
  nextOffset,
  onNext,
  onPrevious,
  pending,
  previousAvailable,
  source,
}: Readonly<{
  caption: string;
  nextOffset: number | null;
  onNext(): void;
  onPrevious(): void;
  pending: boolean;
  previousAvailable: boolean;
  source: string;
}>) {
  return (
    <>
      <pre className="c-pub-content__source">{source}</pre>
      <div className="c-pub-content-pager" aria-label="原文分页">
        <span>{caption}</span>
        <div>
          <button
            className="c-button c-button--ghost c-button--sm"
            type="button"
            disabled={!previousAvailable || pending}
            onClick={onPrevious}
          >
            上一段
          </button>
          <button
            className="c-button c-button--ghost c-button--sm"
            type="button"
            disabled={nextOffset === null || pending}
            onClick={onNext}
          >
            下一段
          </button>
        </div>
      </div>
    </>
  );
}
