'use client';

import { useLayoutEffect, useMemo, useRef } from 'react';
import { useDocumentShuffleSeed } from '@daoyuan/ui/use-document-shuffle-seed';
import type { ApplauseFeaturedTop } from '@daoyuan/applause/domain';
import type { ApplauseWeeklyRankingSnapshot } from '@daoyuan/applause/client/store-contract';
import { isBuiltinGalleryCharacter, type GalleryCharacter } from '@/features/gallery/gallery';
import { orderGalleryCharacters, sourceGalleryOrder, type GalleryOrderingResult } from './gallery-ordering';
import { type GalleryOrderMode } from './gallery';

type UseGalleryOrderingInput = {
  candidates: readonly GalleryCharacter[];
  searchActive: boolean;
  mode: GalleryOrderMode;
  weeklyRanking: ApplauseWeeklyRankingSnapshot;
  featuredTop?: ApplauseFeaturedTop;
  featuredColumnCount?: number;
  featureEnabled: boolean;
  freezeWeeklyRanking: boolean;
};

export function useRetainedWeeklyRanking(
  weeklyRanking: ApplauseWeeklyRankingSnapshot,
  frozen: boolean,
): ApplauseWeeklyRankingSnapshot {
  const retained = useRef(weeklyRanking);
  useLayoutEffect(() => {
    if (!frozen) retained.current = weeklyRanking;
  }, [frozen, weeklyRanking]);
  // `weeklyRanking` and `frozen` drive renders; the ref intentionally carries the last
  // committed non-frozen value and is never expected to trigger an update itself.
  // oxlint-disable-next-line react/refs -- A frozen modal intentionally renders the last committed ranking without advancing or subscribing to the live value.
  return frozen ? retained.current : weeklyRanking;
}

export function useGalleryOrdering({
  candidates,
  searchActive,
  mode,
  weeklyRanking,
  featuredTop,
  featuredColumnCount,
  featureEnabled,
  freezeWeeklyRanking,
}: UseGalleryOrderingInput): GalleryOrderingResult {
  const orderingWeeklyRanking = useRetainedWeeklyRanking(
    weeklyRanking,
    freezeWeeklyRanking,
  );
  // The other orders ignore the ranking, so a new snapshot must not give the memoized grid a new list.
  const rankedBy = mode === 'ranked' ? orderingWeeklyRanking : undefined;
  const shuffleSeed = useDocumentShuffleSeed();

  return useMemo(() => {
    // Workshop characters have no record number or applause to order by: their gallery keeps its index order.
    if (!candidates.every(isBuiltinGalleryCharacter)) return sourceGalleryOrder(candidates);

    return orderGalleryCharacters(candidates, {
      mode,
      searchActive,
      shuffleSeed,
      weeklyRanking: rankedBy,
      featuredTop,
      featuredColumnCount,
      featureEnabled,
    });
  }, [
    candidates,
    featureEnabled,
    featuredColumnCount,
    featuredTop,
    mode,
    searchActive,
    shuffleSeed,
    rankedBy,
  ]);
}
