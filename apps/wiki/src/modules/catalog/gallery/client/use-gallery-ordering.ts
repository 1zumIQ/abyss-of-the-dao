'use client';

import { useLayoutEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import type { ApplauseFeaturedTop } from '@daoyuan/catalog/applause/protocol';
import type { ApplauseWeeklyRankingSnapshot } from '@/modules/catalog/applause/client/client-store-contract';
import type { GalleryCharacter } from '@/modules/catalog/gallery/contracts';
import {
  orderGalleryCharacters,
  type GalleryFeaturedTop,
  type GalleryOrderMode,
  type GalleryOrderingResult,
} from './gallery-ordering';
import { getOrCreateDocumentShuffleSeed } from './document-shuffle-seed';

type UseGalleryOrderingInput = {
  candidates: readonly GalleryCharacter[];
  query: string;
  mode: GalleryOrderMode;
  weeklyRanking: ApplauseWeeklyRankingSnapshot;
  featuredTop?: ApplauseFeaturedTop;
  featuredColumnCount?: number;
  featureEnabled: boolean;
  freezeWeeklyRanking: boolean;
};

function subscribeToDocumentSeed(): () => void {
  return () => undefined;
}

function getDocumentSeedSnapshot(): number | undefined {
  if (typeof document === 'undefined') return undefined;
  return getOrCreateDocumentShuffleSeed(document, () => {
    const seed = new Uint32Array(1);
    window.crypto.getRandomValues(seed);
    return seed[0] ?? 0;
  });
}

function getServerSeedSnapshot(): undefined {
  return undefined;
}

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
  // eslint-disable-next-line react-hooks/refs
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
  query,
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
  const shuffleSeed = useSyncExternalStore(
    subscribeToDocumentSeed,
    getDocumentSeedSnapshot,
    getServerSeedSnapshot,
  );

  return useMemo(() => {
    const galleryFeaturedTop = toGalleryFeaturedTop(featuredTop);

    return orderGalleryCharacters(candidates, {
      mode,
      query,
      // Preserve visible content during hydration; the document-scoped seed
      // replaces this deterministic fallback before discovery ordering settles.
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
    query,
    shuffleSeed,
    orderingWeeklyRanking,
  ]);
}
