'use client';

import { WorkshopListPager } from '@/modules/shell/ui/WorkshopListPager';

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
    <WorkshopListPager
      ariaLabel="清单分页"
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
