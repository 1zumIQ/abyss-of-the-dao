'use client';

import { useCallback, useMemo } from 'react';
import type { VersionKey } from '@daoyuan/catalog/versioning';
import {
  gallerySearchIndexCodec,
  gallerySearchIndexPath,
} from '@/modules/catalog/client-data/domain';
import {
  isRetryableWikiCatalogDataError,
  useWikiCatalogData,
} from '@/modules/catalog/client-data/client';

export type GallerySearchIndexState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'error'; recoverable: boolean }
  | {
      status: 'ready';
      searchTextByCharacterId: ReadonlyMap<number, string>;
    };

export function useGallerySearchIndex({
  version,
  generatedAt,
  revision,
  expectedCharacterIds,
  enabled,
}: {
  version: VersionKey;
  generatedAt: string;
  revision: string;
  expectedCharacterIds: readonly number[];
  enabled: boolean;
}): {
  state: GallerySearchIndexState;
  preload: () => void;
  retry: () => void;
} {
  const {
    data,
    error,
    isLoading,
    mutate,
    preload,
  } = useWikiCatalogData(
    gallerySearchIndexPath(version, revision),
    gallerySearchIndexCodec,
    { sourceVersion: version, generatedAt, revision },
    enabled,
  );

  const searchTextByCharacterId = useMemo(() => {
    if (data === undefined) return null;

    const expectedIds = new Set(expectedCharacterIds);
    if (expectedIds.size !== expectedCharacterIds.length) return null;
    if (data.entries.length !== expectedIds.size) return null;
    if (data.entries.some((entry) => !expectedIds.has(entry.id))) return null;

    return new Map(
      data.entries.map((entry) => [entry.id, entry.searchText]),
    );
  }, [data, expectedCharacterIds]);
  const hasInvalidClosure = data !== undefined
    && searchTextByCharacterId === null;

  const retry = useCallback(() => {
    void mutate();
  }, [mutate]);

  const state = useMemo<GallerySearchIndexState>(() => {
    if (!enabled) return { status: 'idle' };
    if (searchTextByCharacterId) {
      return { status: 'ready', searchTextByCharacterId };
    }
    if ((error || hasInvalidClosure) && !isLoading) {
      return {
        status: 'error',
        recoverable: !hasInvalidClosure
          && isRetryableWikiCatalogDataError(error),
      };
    }
    return { status: 'loading' };
  }, [
    enabled,
    error,
    hasInvalidClosure,
    isLoading,
    searchTextByCharacterId,
  ]);

  return { state, preload, retry };
}
