'use client';

import { CATALOG_SEARCH_QUERY_PARAM } from './search-query';
import {
  createContext,
  type ReactNode,
  useContext,
  useMemo,
  useSyncExternalStore,
} from 'react';
import { findSearchHighlightRanges } from '@daoyuan/search/query';

const CATALOG_SEARCH_LOCATION_EVENT = 'daoyuan:catalog-search-location-change';
const SearchHighlightQueryContext = createContext('');

function subscribeToLocationSearch(onStoreChange: () => void): () => void {
  if (typeof window === 'undefined') return () => {};

  window.addEventListener('popstate', onStoreChange);
  window.addEventListener(CATALOG_SEARCH_LOCATION_EVENT, onStoreChange);

  return () => {
    window.removeEventListener('popstate', onStoreChange);
    window.removeEventListener(CATALOG_SEARCH_LOCATION_EVENT, onStoreChange);
  };
}

function getLocationSearchSnapshot(): string {
  return typeof window === 'undefined' ? '' : window.location.search;
}

function getServerLocationSearchSnapshot(): string {
  return '';
}

export function useCatalogLocationSearch(): string {
  return useSyncExternalStore(
    subscribeToLocationSearch,
    getLocationSearchSnapshot,
    getServerLocationSearchSnapshot,
  );
}

function notifyCatalogSearchLocationChange(): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new Event(CATALOG_SEARCH_LOCATION_EVENT));
}

export function replaceCatalogSearchQuery(query: string): void {
  if (typeof window === 'undefined') return;

  const url = new URL(window.location.href);
  if (query.trim()) {
    url.searchParams.set(CATALOG_SEARCH_QUERY_PARAM, query);
  } else {
    url.searchParams.delete(CATALOG_SEARCH_QUERY_PARAM);
  }

  window.history.replaceState(
    window.history.state,
    '',
    `${url.pathname}${url.search}${url.hash}`,
  );
  notifyCatalogSearchLocationChange();
}

/**
 * Moves to another query of the current page without a request, as a new
 * history entry or in place of the current one; `useCatalogLocationSearch`
 * follows, and Back returns to the earlier query.
 */
export function navigateCatalogLocation(href: string, history: 'push' | 'replace'): void {
  if (history === 'push') window.history.pushState(null, '', href);
  else window.history.replaceState(window.history.state, '', href);
  notifyCatalogSearchLocationChange();
}

export function SearchHighlightProvider({
  query,
  children,
}: {
  query: string;
  children: ReactNode;
}) {
  return (
    <SearchHighlightQueryContext.Provider value={query}>
      {children}
    </SearchHighlightQueryContext.Provider>
  );
}

export function SearchHighlightLocationProvider({
  children,
  fallbackSearch,
}: {
  children: ReactNode;
  fallbackSearch?: string;
}) {
  const locationSearch = useCatalogLocationSearch();
  const query = useMemo(() => (
    new URLSearchParams(locationSearch).get(CATALOG_SEARCH_QUERY_PARAM)
      ?? new URLSearchParams(fallbackSearch).get(CATALOG_SEARCH_QUERY_PARAM)
      ?? ''
  ), [fallbackSearch, locationSearch]);

  return (
    <SearchHighlightProvider query={query}>
      {children}
    </SearchHighlightProvider>
  );
}

export function useSearchHighlightQuery(): string {
  return useContext(SearchHighlightQueryContext);
}

function SearchHighlight({ children }: { children: ReactNode }) {
  return <mark className="c-catalog-highlight c-search-highlight">{children}</mark>;
}

export function SearchHighlightedText({
  text,
  query,
}: {
  text: string;
  query?: string;
}) {
  const contextQuery = useSearchHighlightQuery();
  const effectiveQuery = query ?? contextQuery;
  const ranges = useMemo(
    () => findSearchHighlightRanges(text, effectiveQuery),
    [effectiveQuery, text],
  );

  if (ranges.length === 0) return text;

  const parts: ReactNode[] = [];
  let cursor = 0;

  for (const range of ranges) {
    if (range.start > cursor) {
      parts.push(text.slice(cursor, range.start));
    }
    parts.push(
      <SearchHighlight key={`${range.start}:${range.end}`}>
        {text.slice(range.start, range.end)}
      </SearchHighlight>,
    );
    cursor = range.end;
  }

  if (cursor < text.length) {
    parts.push(text.slice(cursor));
  }

  return <>{parts}</>;
}
