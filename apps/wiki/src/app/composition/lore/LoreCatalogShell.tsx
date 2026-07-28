'use client';

import {
  useCallback,
  useDeferredValue,
  useMemo,
  useSyncExternalStore,
  type MouseEvent,
  type ReactNode,
} from 'react';
import { usePathname } from 'next/navigation';
import type { VersionKey } from '@daoyuan/catalog/versioning';
import { Button } from '@daoyuan/ui/button';
import {
  filterLoreEntries,
  filterLoreGroups,
  hasCompleteLoreSearchIndex,
  mergeLoreGroupSearchText,
} from './lore-filtering';
import { LORE_SEARCH_QUERY_PARAM, readLoreSearchQuery, withLoreSearchQuery } from '@daoyuan/catalog/lore/routes';
import { normalizeSearchQuery } from '@daoyuan/catalog/search';
import type { LoreCategoryGroup } from '@daoyuan/catalog/lore/domain';
import { LoreDirectory, LoreMobileControls } from './LoreDirectory';
import { LoreSearchResultsPage } from './LoreDirectoryPages';
import { useLoreSearchIndex } from '@/modules/catalog/lore/client';
import { isRetryableWikiCatalogDataError } from '@/modules/catalog/client-data/client';
import { LoreSearchNavigationProvider } from '@/modules/catalog/lore/ui/LoreSearchNavigation';

const LORE_SEARCH_LOCATION_EVENT = 'daoyuan:lore-search-location-change';

type LoreCatalogShellProps = {
  version: VersionKey;
  generatedAt: string;
  searchIndexRevision: string;
  groups: LoreCategoryGroup[];
  children: ReactNode;
};

type LoreSearchState = 'idle' | 'loading' | 'error' | 'ready';

export function LoreCatalogShell({
  version,
  generatedAt,
  searchIndexRevision,
  groups,
  children,
}: LoreCatalogShellProps) {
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
  const isSearching = Boolean(normalizedQuery);
  const searchIndex = useLoreSearchIndex(
    version,
    generatedAt,
    searchIndexRevision,
    isSearching,
  );
  const isEntryRoute = useMemo(
    () => isLoreEntryPath(pathname ?? ''),
    [pathname],
  );
  const baseEntries = useMemo(
    () => groups.flatMap((group) => group.entries),
    [groups],
  );
  const hasCompleteSearchIndex = useMemo(
    () => searchIndex.data
      ? hasCompleteLoreSearchIndex(baseEntries, searchIndex.data.entries)
      : false,
    [baseEntries, searchIndex.data],
  );
  const searchState: LoreSearchState = !isSearching
    ? 'idle'
    : searchIndex.data && hasCompleteSearchIndex
      ? 'ready'
      : searchIndex.error || searchIndex.data
        ? 'error'
        : 'loading';
  const searchableGroups = useMemo(
    () => searchIndex.data
      ? mergeLoreGroupSearchText(groups, searchIndex.data.entries)
      : groups,
    [groups, searchIndex.data],
  );
  const searchableEntries = useMemo(
    () => searchableGroups.flatMap((group) => group.entries),
    [searchableGroups],
  );
  const filteredEntries = useMemo(
    () => searchState === 'ready'
      ? filterLoreEntries(searchableEntries, normalizedQuery)
      : baseEntries,
    [baseEntries, normalizedQuery, searchableEntries, searchState],
  );
  const filteredGroups = useMemo(
    () => searchState === 'ready'
      ? filterLoreGroups(searchableGroups, normalizedQuery)
      : groups,
    [groups, normalizedQuery, searchableGroups, searchState],
  );
  const totalCount = baseEntries.length;
  const showSearchPage = isSearching && !isEntryRoute;
  const directoryStatusLabel = searchState === 'loading'
    ? '全文索引加载中'
    : searchState === 'error'
      ? '搜索暂不可用'
      : undefined;
  const inlineSearchState = isEntryRoute
    && (searchState === 'loading' || searchState === 'error')
    ? searchState
    : null;
  const searchErrorRecoverable = isRetryableWikiCatalogDataError(
    searchIndex.error,
  );
  const mutateSearchIndex = searchIndex.mutate;
  const handleLoreLinkClick = useCallback((event: MouseEvent<HTMLElement>) => {
    preserveLoreSearchOnAnchorClick(event, query, version);
  }, [query, version]);
  const retrySearchIndex = useCallback(() => {
    void mutateSearchIndex();
  }, [mutateSearchIndex]);

  return (
    <article className="c-character-detail__shell c-lore-page__shell" onClickCapture={handleLoreLinkClick}>
      <LoreDirectory
        version={version}
        groups={groups}
        query={query}
        onQueryChange={setQuery}
        onSearchIntent={searchIndex.preload}
        normalizedQuery={normalizedQuery}
        filteredGroups={filteredGroups}
        resultCount={filteredEntries.length}
        totalCount={totalCount}
        searchStatusLabel={directoryStatusLabel}
      />
      <LoreSearchNavigationProvider
        isActive={searchState === 'ready'}
        entries={filteredEntries}
        query={deferredQuery}
      >
        <section
          className="c-character-detail__reader-panel c-lore-page__reader"
          aria-label="设定正文"
        >
          {inlineSearchState ? (
            <LoreSearchInlineState
              state={inlineSearchState}
              isRetrying={searchIndex.isValidating}
              recoverable={searchErrorRecoverable}
              onRetry={retrySearchIndex}
            />
          ) : null}
          {showSearchPage ? (
            <LoreSearchResultsPage
              version={version}
              entries={filteredEntries}
              totalCount={totalCount}
              query={deferredQuery}
              state={searchState === 'idle' ? 'loading' : searchState}
              errorRecoverable={searchErrorRecoverable}
              isRetrying={searchIndex.isValidating}
              onRetry={retrySearchIndex}
            />
          ) : (!isSearching || isEntryRoute) ? children : null}
          <LoreMobileControls
            version={version}
            query={query}
            onQueryChange={setQuery}
            onSearchIntent={searchIndex.preload}
            normalizedQuery={normalizedQuery}
            filteredGroups={filteredGroups}
            resultCount={filteredEntries.length}
            totalCount={totalCount}
            searchStatusLabel={directoryStatusLabel}
          />
        </section>
      </LoreSearchNavigationProvider>
    </article>
  );
}

function LoreSearchInlineState({
  state,
  isRetrying,
  recoverable,
  onRetry,
}: {
  state: Exclude<LoreSearchState, 'idle' | 'ready'>;
  isRetrying: boolean;
  recoverable: boolean;
  onRetry: () => void;
}) {
  const isError = state === 'error';

  return (
    <div
      className="c-lore-search-state c-lore-search-state--inline"
      role={isError ? 'alert' : 'status'}
      aria-live="polite"
    >
      <strong>{isError ? '全文搜索暂不可用' : '正在加载全文索引'}</strong>
      <p>
        {isError
          ? recoverable
            ? '设定目录仍可浏览，请重新加载搜索数据。'
            : '搜索数据与当前页面不一致，请刷新页面后再试。'
          : '设定目录已经可用，搜索结果会在加载完成后一次显示。'}
      </p>
      {isError && recoverable ? (
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={isRetrying}
          onClick={onRetry}
        >
          {isRetrying ? '正在重试…' : '重新加载'}
        </Button>
      ) : null}
    </div>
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
