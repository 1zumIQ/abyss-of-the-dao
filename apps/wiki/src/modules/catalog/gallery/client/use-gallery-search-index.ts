'use client';

import type { VersionKey } from '@daoyuan/catalog/versioning';
import { useMemo } from 'react';
import {
  useCatalogSearch,
  type CatalogSearchState,
} from '@/modules/catalog/search/client/use-catalog-search';

export type GallerySearchIndexState = CatalogSearchState;

export function useGallerySearchIndex({
  version,
  generatedAt,
  expectedCharacterIds,
  query,
  enabled,
  includeContent = true,
}: {
  version: VersionKey;
  generatedAt: string;
  expectedCharacterIds: readonly number[];
  query: string;
  enabled: boolean;
  includeContent?: boolean;
}): {
  state: GallerySearchIndexState;
  preload: () => void;
  retry: () => void;
} {
  const expectedKeys = useMemo(
    () => expectedCharacterIds.map((id) => `character:${id}`),
    [expectedCharacterIds],
  );
  return useCatalogSearch({
    identity: { sourceVersion: version, generatedAt, scope: 'characters' },
    expectedKeys,
    query,
    enabled,
    includeContent,
  });
}
