'use client';

import { useCallback, useDeferredValue, useMemo, useState } from 'react';
import { wikiEntrySearchKey } from '@daoyuan/content/search';
import type { WikiEntryKind } from '@daoyuan/content/wiki-dataset/identity';
import type { WorkshopSearchScope } from '@daoyuan/content/workshop-search';
import { normalizeSearchQuery } from '@daoyuan/search/query';
import { rankCatalogSearchItems } from '@daoyuan/search/ranking';
import { useCatalogSearchSession } from '@/shared/search/CatalogSearchSessionProvider';
import { workshopSearchSource } from '@/shared/search/search-source';
import { useCatalogSearch, type CatalogSearchState } from '@/shared/search/use-catalog-search';

export type WorkshopSearch<Item> = Readonly<{
  /** False when the page's Dataset publishes no search: the page shows no search box. */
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
 * Search over a Workshop package list. The query is client state: list pages
 * are stored without their query string. `scopeIds` are every entry of the
 * scope the Dataset's manifest lists, which its index must hold exactly;
 * `items` are the ones this page lists. Results are those items ranked by the
 * hits; while the index loads, or without a query, every item is listed in
 * its given order.
 */
export function useWorkshopSearch<Item extends Readonly<{ id: string }>>({
  packageId,
  scope,
  scopeIds,
  items,
}: Readonly<{
  packageId: string;
  scope: WorkshopSearchScope;
  scopeIds: readonly string[];
  items: readonly Item[];
}>): WorkshopSearch<Item> {
  const source = workshopSearchSource(packageId);
  const searchable = useCatalogSearchSession(source) !== null;
  const [query, setQuery] = useState('');
  const deferredQuery = useDeferredValue(query);
  const searching = searchable && normalizeSearchQuery(deferredQuery).length > 0;
  const keyOf = useCallback((item: Item) => wikiEntrySearchKey(ENTRY_KIND[scope], item.id), [scope]);
  const expectedKeys = useMemo(
    () => scopeIds.map((id) => wikiEntrySearchKey(ENTRY_KIND[scope], id)),
    [scope, scopeIds],
  );
  const search = useCatalogSearch({
    identity: { sourceVersion: source, scope },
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
