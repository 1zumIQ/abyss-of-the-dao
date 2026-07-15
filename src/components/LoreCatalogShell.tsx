'use client';

import { useCallback, useDeferredValue, useMemo, useSyncExternalStore, type MouseEvent, type ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import type { VersionKey } from '@/modules/catalog/versioning';
import { filterLoreEntries, filterLoreGroups } from '../domain/filterLore';
import { LORE_SEARCH_QUERY_PARAM, readLoreSearchQuery, withLoreSearchQuery } from '@/modules/catalog/lore/routes';
import { normalizeSearchQuery } from '@/modules/catalog/search';
import type { LoreCategoryGroup } from '@/modules/catalog/lore/domain';
import { LoreDirectory, LoreMobileControls } from './LoreDirectory';
import { LoreSearchResultsPage } from './LorePages';
import { LoreSearchNavigationProvider } from './LoreSearchNavigation';

const LORE_SEARCH_LOCATION_EVENT = 'daoyuan:lore-search-location-change';

type LoreCatalogShellProps = {
  version: VersionKey;
  groups: LoreCategoryGroup[];
  children: ReactNode;
};

export function LoreCatalogShell({ version, groups, children }: LoreCatalogShellProps) {
  const pathname = usePathname();
  const locationSearch = useLocationSearch();
  const query = useMemo(
    () => readLoreSearchQuery(locationSearch),
    [locationSearch],
  );
  const setQuery = useCallback((value: string) => {
    if (typeof window === 'undefined') return;

    const params = new URLSearchParams(window.location.search);
    if (value.trim()) {
      params.set(LORE_SEARCH_QUERY_PARAM, value);
    } else {
      params.delete(LORE_SEARCH_QUERY_PARAM);
    }

    const nextSearch = params.toString();
    const nextHref = `${pathname}${nextSearch ? `?${nextSearch}` : ''}${window.location.hash}`;
    window.history.replaceState(null, '', nextHref);
    window.dispatchEvent(new Event(LORE_SEARCH_LOCATION_EVENT));
  }, [pathname]);

  const deferredQuery = useDeferredValue(query);
  const normalizedQuery = normalizeSearchQuery(deferredQuery);
  const isEntryRoute = useMemo(
    () => isLoreEntryPath(pathname ?? ''),
    [pathname],
  );
  const allEntries = useMemo(
    () => groups.flatMap((group) => group.entries),
    [groups],
  );
  const filteredEntries = useMemo(
    () => filterLoreEntries(allEntries, normalizedQuery),
    [allEntries, normalizedQuery],
  );
  const filteredGroups = useMemo(
    () => filterLoreGroups(groups, normalizedQuery),
    [groups, normalizedQuery],
  );
  const totalCount = allEntries.length;
  const isSearching = Boolean(normalizedQuery);
  const showSearchResults = isSearching && !isEntryRoute;
  const handleLoreLinkClick = useCallback((event: MouseEvent<HTMLElement>) => {
    preserveLoreSearchOnAnchorClick(event, query, version);
  }, [query, version]);

  return (
    <article className="c-character-detail__shell c-lore-page__shell" onClickCapture={handleLoreLinkClick}>
      <LoreDirectory
        version={version}
        groups={groups}
        query={query}
        onQueryChange={setQuery}
        normalizedQuery={normalizedQuery}
        filteredGroups={filteredGroups}
        resultCount={filteredEntries.length}
        totalCount={totalCount}
      />
      <LoreSearchNavigationProvider
        isActive={isSearching}
        entries={filteredEntries}
        query={deferredQuery}
      >
        <section className="c-character-detail__reader-panel c-lore-page__reader" aria-label="设定正文">
          {showSearchResults ? (
            <LoreSearchResultsPage
              version={version}
              entries={filteredEntries}
              totalCount={totalCount}
              query={deferredQuery}
            />
          ) : children}
          <LoreMobileControls
            version={version}
            query={query}
            onQueryChange={setQuery}
            normalizedQuery={normalizedQuery}
            filteredGroups={filteredGroups}
            resultCount={filteredEntries.length}
            totalCount={totalCount}
          />
        </section>
      </LoreSearchNavigationProvider>
    </article>
  );
}

function useLocationSearch() {
  return useSyncExternalStore(subscribeToLocationSearch, getLocationSearchSnapshot, getServerLocationSearchSnapshot);
}

function subscribeToLocationSearch(onStoreChange: () => void) {
  if (typeof window === 'undefined') return () => {};

  window.addEventListener('popstate', onStoreChange);
  window.addEventListener(LORE_SEARCH_LOCATION_EVENT, onStoreChange);

  return () => {
    window.removeEventListener('popstate', onStoreChange);
    window.removeEventListener(LORE_SEARCH_LOCATION_EVENT, onStoreChange);
  };
}

function getLocationSearchSnapshot() {
  return typeof window === 'undefined' ? '' : window.location.search;
}

function getServerLocationSearchSnapshot() {
  return '';
}

function isLoreEntryPath(pathname: string): boolean {
  const segments = pathname.split('/').filter(Boolean);
  return segments[1] === 'lore' && Boolean(segments[3]);
}

function preserveLoreSearchOnAnchorClick(
  event: MouseEvent<HTMLElement>,
  query: string,
  version: VersionKey,
) {
  if (!query.trim() || event.defaultPrevented || event.button !== 0 || event.metaKey || event.altKey || event.ctrlKey || event.shiftKey) {
    return;
  }

  if (typeof window === 'undefined') return;
  if (!(event.target instanceof Element)) return;

  const anchor = event.target.closest('a[href]');
  if (!(anchor instanceof HTMLAnchorElement)) return;
  if (anchor.target || anchor.hasAttribute('download')) return;

  const href = anchor.getAttribute('href');
  if (!href || href.startsWith('#')) return;

  const url = new URL(href, window.location.origin);
  if (url.origin !== window.location.origin) return;
  if (url.searchParams.has(LORE_SEARCH_QUERY_PARAM)) return;

  const loreIndexPath = `/${version}/lore`;
  if (url.pathname !== loreIndexPath && !url.pathname.startsWith(`${loreIndexPath}/`)) return;

  anchor.setAttribute('href', withLoreSearchQuery(`${url.pathname}${url.search}${url.hash}`, query));
}
