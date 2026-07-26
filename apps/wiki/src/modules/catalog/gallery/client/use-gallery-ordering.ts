'use client';

import { useLayoutEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import type { ApplauseWeeklyRankingSnapshot } from '@/modules/catalog/applause/client';
import type { VersionKey } from '@daoyuan/catalog/versioning';
import type { GalleryCharacter } from '@/modules/catalog/gallery/contracts';
import type { GallerySearchTextByCharacterId } from './character-search';
import {
  orderGalleryCharacters,
  type GalleryFeaturedTop,
  type GalleryOrderMode,
  type GalleryOrderingResult,
} from './gallery-ordering';
import { getOrCreateDocumentShuffleSeed } from './document-shuffle-seed';

type UseGalleryOrderingInput = {
  candidates: readonly GalleryCharacter[];
  version: VersionKey;
  query: string;
  searchTextByCharacterId?: GallerySearchTextByCharacterId;
  mode: GalleryOrderMode;
  weeklyRanking: ApplauseWeeklyRankingSnapshot;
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

export function useGalleryOrdering({
  candidates,
  version,
  query,
  searchTextByCharacterId,
  mode,
  weeklyRanking,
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
    const featuredTop = orderingWeeklyRanking.featuredTopByVersion?.[version];
    const galleryFeaturedTop: GalleryFeaturedTop | undefined = featuredTop?.state === 'ready'
      ? {
        state: 'ready',
        source: featuredTop.source,
        characterIds: featuredTop.characters.map(({ characterId }) => characterId),
      }
      : featuredTop?.state === 'unavailable'
        ? {
          // The weekly response already contains a complete current-week map.
          // Keep the Gallery useful when only the optional historical source
          // failed by deriving an honest current-week Top N locally.
          state: 'ready',
          source: 'current',
          characterIds: [],
        }
        : undefined;

    if (shuffleSeed === undefined && mode !== 'legacy') {
      return {
        characters: [],
        featuredRow: featureEnabled && orderingWeeklyRanking.state !== 'failed'
          ? { state: 'loading' as const }
          : undefined,
        appliedMode: 'random' as const,
      };
    }

    return orderGalleryCharacters(candidates, {
      mode,
      query,
      searchTextByCharacterId,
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
    mode,
    query,
    searchTextByCharacterId,
    shuffleSeed,
    orderingWeeklyRanking,
    version,
  ]);
}
