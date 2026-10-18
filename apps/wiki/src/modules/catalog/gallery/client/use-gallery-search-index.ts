'use client';

import type { VersionKey } from '@daoyuan/catalog/versioning';
import { useMemo } from 'react';
import { useCatalogSearch } from '@/modules/catalog/search/client';
import type { SearchHit } from '@daoyuan/search/ranking';

export type GallerySearchIndexState =
  | { status: 'idle' }
  | { status: 'loading' }
  | {
      status: 'error';
      recoverable: boolean;
      reason: 'stale-resource' | 'provider-failed';
    }
  | {
      status: 'ready';
      hits: readonly SearchHit<string, 'orama' | 'substring'>[];
    };

export function useGallerySearchIndex({
  version,
  generatedAt,
  expectedCharacterIds,
  query,
  enabled,
}: {
  version: VersionKey;
  generatedAt: string;
  expectedCharacterIds: readonly number[];
  query: string;
  enabled: boolean;
}): {
  state: GallerySearchIndexState;
  preload: () => void;
  retry: () => void;
} {
  const expectedKeys = useMemo(
    () => expectedCharacterIds.map((id) => `character:${id}`),
    [expectedCharacterIds],
  );
  const search = useCatalogSearch({
    identity: { sourceVersion: version, generatedAt, scope: 'characters' },
    expectedKeys,
    query,
    enabled,
  });
  return {
    state: search.state.status === 'ready'
      ? { status: 'ready', hits: search.state.hits }
      : search.state,
    preload: search.preload,
    retry: search.retry,
  };
}
