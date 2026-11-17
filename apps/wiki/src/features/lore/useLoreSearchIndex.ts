'use client';

import { useMemo } from 'react';
import { useCatalogSearch } from '@/shared/search/use-catalog-search';
import { loreEntrySearchKey, loreSearchIdentity, type LoreListEntry, type LoreSource } from './lore-source';

/** Search over every entry of a list, which its search index holds exactly. */
export function useLoreSearchIndex(
  source: LoreSource,
  entries: readonly LoreListEntry[],
  query: string,
  enabled: boolean,
) {
  const expectedKeys = useMemo(() => entries.map(loreEntrySearchKey), [entries]);
  return useCatalogSearch({
    identity: loreSearchIdentity(source),
    expectedKeys,
    query,
    enabled,
  });
}
