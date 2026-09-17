'use client';

import { WorkshopListPager } from '@/modules/shell/ui';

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
  return (
    <WorkshopListPager
      caption={`已显示至 ${currentEnd} / ${totalCount}`}
      nextAvailable={nextOffset !== null}
      onNext={onNext}
      onPrevious={onPrevious}
      pending={pending}
      previousAvailable={previousAvailable}
      variant="ghost"
    />
  );
}
