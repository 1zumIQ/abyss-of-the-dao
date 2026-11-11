'use client';

import { useLayoutEffect, useMemo, useRef } from 'react';
import { useDocumentShuffleSeed } from '@daoyuan/ui/use-document-shuffle-seed';
import type { ApplauseFeaturedTop } from '@daoyuan/applause/protocol';
import type { ApplauseWeeklyRankingSnapshot } from '@daoyuan/applause/client/store-contract';
import { isBuiltinGalleryCharacter, type GalleryCharacter } from '@/features/gallery/gallery';
import { orderGalleryCharacters, type GalleryFeaturedTop, type GalleryOrderingResult } from './gallery-ordering';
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

function toGalleryFeaturedTop(
  featuredTop: ApplauseFeaturedTop | undefined,
): GalleryFeaturedTop | undefined {
  if (featuredTop?.state !== 'ready') {
    return featuredTop ? { state: 'unavailable' } : undefined;
  }
  return {
    state: 'ready',
    source: featuredTop.source,
    characterIds: featuredTop.characters.map(({ characterId }) => characterId),
  };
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
  const shuffleSeed = useDocumentShuffleSeed();

  return useMemo(() => {
    // Workshop characters have no record number or applause to order by: their gallery keeps its index order.
    if (!candidates.every(isBuiltinGalleryCharacter)) return { characters: [...candidates], appliedMode: 'legacy' };
    const galleryFeaturedTop = toGalleryFeaturedTop(featuredTop);

    return orderGalleryCharacters(candidates, {
      mode,
      searchActive,
      // The random tail is a skeleton until the seed hydrates (see
      // docs/architecture/gallery-ordering-architecture.md §8.1), so this
      // placeholder seed never reaches the viewport.
      shuffleSeed: shuffleSeed ?? 0,
      weeklyRanking: orderingWeeklyRanking,
      featuredTop: galleryFeaturedTop,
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
    orderingWeeklyRanking,
  ]);
}
