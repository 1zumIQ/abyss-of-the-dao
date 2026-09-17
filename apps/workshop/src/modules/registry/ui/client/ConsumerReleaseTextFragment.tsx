'use client';

import { WorkshopListPager } from '@/modules/shell/ui/WorkshopListPager';

export function ConsumerReleaseTextPager({
  caption,
  nextOffset,
  onNext,
  onPrevious,
  pending,
  previousAvailable,
}: Readonly<{
  caption: string;
  nextOffset: number | null;
  onNext(): void;
  onPrevious(): void;
  pending: boolean;
  previousAvailable: boolean;
}>) {
  return (
    <WorkshopListPager
      ariaLabel="原文分页"
      caption={caption}
      labels="segment"
      nextAvailable={nextOffset !== null}
      onNext={onNext}
      onPrevious={onPrevious}
      pending={pending}
      previousAvailable={previousAvailable}
      variant="ghost"
    />
  );
}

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
      <ConsumerReleaseTextPager
        caption={caption}
        nextOffset={nextOffset}
        pending={pending}
        previousAvailable={previousAvailable}
        onPrevious={onPrevious}
        onNext={onNext}
      />
    </>
  );
}
