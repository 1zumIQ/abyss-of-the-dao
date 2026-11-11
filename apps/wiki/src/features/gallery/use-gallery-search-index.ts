'use client';

import { wikiEntrySearchKey } from '@daoyuan/content/search';
import { builtinWikiEntryId } from '@daoyuan/content/wiki-dataset/identity';
import type { VersionKey } from '@daoyuan/content/versioning';
import { useMemo } from 'react';
import {
  useCatalogSearch,
  type CatalogSearchState,
} from '@/shared/search/use-catalog-search';

export type GallerySearchIndexState = CatalogSearchState;

export function useGallerySearchIndex({
  version,
  expectedCharacterIds,
  query,
  enabled,
  includeContent = true,
}: {
  version: VersionKey;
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
    () => expectedCharacterIds.map((id) => wikiEntrySearchKey('character', builtinWikiEntryId(id))),
    [expectedCharacterIds],
  );
  return useCatalogSearch({
    identity: { sourceVersion: version, scope: 'characters' },
    expectedKeys,
    query,
    enabled,
    includeContent,
  });
}
