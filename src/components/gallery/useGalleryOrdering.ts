'use client';

import { useMemo, useSyncExternalStore } from 'react';
import type { ApplauseWeeklyRankingSnapshot } from '../../applause/client-store-contract';
import type { CharacterRecord } from '../../domain/character';
import {
  orderGalleryCharacters,
  type GalleryOrderMode,
  type GalleryOrderingResult,
} from '../../domain/galleryOrdering';
import { getOrCreateDocumentShuffleSeed } from './documentShuffleSeed';

type UseGalleryOrderingInput = {
  candidates: readonly CharacterRecord[];
  query: string;
  mode: GalleryOrderMode;
  weeklyRanking: ApplauseWeeklyRankingSnapshot;
  featuredColumnCount?: number;
  featureEnabled: boolean;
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

export function useGalleryOrdering({
  candidates,
  query,
  mode,
  weeklyRanking,
  featuredColumnCount,
  featureEnabled,
}: UseGalleryOrderingInput): GalleryOrderingResult {
  const shuffleSeed = useSyncExternalStore(
    subscribeToDocumentSeed,
    getDocumentSeedSnapshot,
    getServerSeedSnapshot,
  );

  return useMemo(() => {
    if (shuffleSeed === undefined) {
      return {
        characters: [],
        featuredRow: featureEnabled && weeklyRanking.state !== 'failed'
          ? { state: 'loading' as const }
          : undefined,
        appliedMode: 'random' as const,
      };
    }

    return orderGalleryCharacters(candidates, {
      mode,
      query,
      shuffleSeed,
      weeklyRanking,
      featuredColumnCount,
      featureEnabled,
    });
  }, [
    candidates,
    featureEnabled,
    featuredColumnCount,
    mode,
    query,
    shuffleSeed,
    weeklyRanking,
  ]);
}
