'use client';

import { useCallback, useDeferredValue, useMemo, useState } from 'react';
import { wikiEntrySearchKey } from '@daoyuan/content/search';
import type { WikiEntryKind } from '@daoyuan/content/wiki-dataset/identity';
import { WORKSHOP_SEARCH_SOURCE, type WorkshopSearchScope } from '@daoyuan/content/workshop-search';
import { normalizeSearchQuery } from '@daoyuan/search/query';
import { rankCatalogSearchItems } from '@daoyuan/search/ranking';
import { useCatalogSearchSession } from '@/shared/search/CatalogSearchSessionProvider';
import { useCatalogSearch, type CatalogSearchState } from '@/shared/search/use-catalog-search';

export type WorkshopSearch<Item> = Readonly<{
  /** False when the page's catalog publishes no Workshop search: the page shows no search box. */
  searchable: boolean;
  query: string;
  setQuery(query: string): void;
  /** The query the results answer, behind `query` while typing. */
  deferredQuery: string;
  searching: boolean;
  state: CatalogSearchState;
  results: readonly Item[];
  preload(): void;
  retry(): void;
}>;

const ENTRY_KIND = { characters: 'character', lore: 'lore' } as const satisfies Record<WorkshopSearchScope, WikiEntryKind>;

/**
 * Search over a Workshop list, through the catalog's one Workshop search. The
 * query is client state: list pages are stored without their query string.
 * `items` are every entry of the scope the catalog's index lists, which the
 * search index must hold exactly. Results are those items ranked by the hits;
 * while the index loads, or without a query, every item is listed in its
 * given order.
 */
export function useWorkshopSearch<Item extends Readonly<{ id: string }>>({
  scope,
  items,
}: Readonly<{
  scope: WorkshopSearchScope;
  items: readonly Item[];
}>): WorkshopSearch<Item> {
  const searchable = useCatalogSearchSession(WORKSHOP_SEARCH_SOURCE) !== null;
  const [query, setQuery] = useState('');
  const deferredQuery = useDeferredValue(query);
  const searching = searchable && normalizeSearchQuery(deferredQuery).length > 0;
  const keyOf = useCallback((item: Item) => wikiEntrySearchKey(ENTRY_KIND[scope], item.id), [scope]);
  const expectedKeys = useMemo(() => items.map(keyOf), [items, keyOf]);
  const search = useCatalogSearch({
    identity: { sourceVersion: WORKSHOP_SEARCH_SOURCE, scope },
    expectedKeys,
    query: deferredQuery,
    enabled: searching,
  });
  const results = useMemo(
    () => search.state.status === 'ready' ? rankCatalogSearchItems(items, search.state.hits, keyOf) : items,
    [items, keyOf, search.state],
  );

  return {
    searchable,
    query,
    setQuery,
    deferredQuery,
    searching,
    state: search.state,
    results,
    preload: search.preload,
    retry: search.retry,
  };
}
