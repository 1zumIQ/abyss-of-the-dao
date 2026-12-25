'use client';

import { wikiEntrySearchKey } from '@daoyuan/content/search/keys';
import type { WikiEntryId } from '@daoyuan/content/wiki-dataset/identity';
import { useMemo } from 'react';
import type { GallerySource } from '@/features/gallery/gallery';
import { gallerySearchIdentity } from '@/features/gallery/gallery-source';
import {
  useCatalogSearch,
  type CatalogSearchState,
} from '@/shared/search/use-catalog-search';

export type GallerySearchIndexState = CatalogSearchState;

export function useGallerySearchIndex({
  source,
  expectedEntryIds,
  query,
  enabled,
  includeContent = true,
}: {
  source: GallerySource;
  expectedEntryIds: readonly WikiEntryId[];
  query: string;
  enabled: boolean;
  includeContent?: boolean;
}): {
  state: GallerySearchIndexState;
  preload: () => void;
  retry: () => void;
} {
  const expectedKeys = useMemo(
    () => expectedEntryIds.map((id) => wikiEntrySearchKey('character', id)),
    [expectedEntryIds],
  );
  return useCatalogSearch({
    identity: gallerySearchIdentity(source),
    expectedKeys,
    query,
    enabled,
    includeContent,
  });
}
