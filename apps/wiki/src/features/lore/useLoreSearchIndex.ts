'use client';

import { wikiEntrySearchKey } from '@daoyuan/content/search';
import { builtinWikiEntryId } from '@daoyuan/content/wiki-dataset/identity';
import type { VersionKey } from '@daoyuan/content/versioning';
import { useMemo } from 'react';
import { useCatalogSearch } from '@/shared/search/use-catalog-search';

export function useLoreSearchIndex(
  version: VersionKey,
  expectedEntryIds: readonly number[],
  query: string,
  enabled: boolean,
) {
  const expectedKeys = useMemo(
    () => expectedEntryIds.map((id) => wikiEntrySearchKey('lore', builtinWikiEntryId(id))),
    [expectedEntryIds],
  );
  return useCatalogSearch({
    identity: { sourceVersion: version, scope: 'lore' },
    expectedKeys,
    query,
    enabled,
  });
}
