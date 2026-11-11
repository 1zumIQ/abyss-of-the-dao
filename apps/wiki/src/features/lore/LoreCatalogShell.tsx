'use client';

import { publicPathname } from '@daoyuan/i18n/routing';
import { messages } from "./messages";
import { useTranslations } from '@daoyuan/i18n/react';

import {
  useCallback,
  useDeferredValue,
  useMemo,
  type MouseEvent,
  type ReactNode,
} from 'react';
import { usePathname } from 'next/navigation';
import { Button } from '@daoyuan/ui/button';
import { groupRankedLoreEntries } from '@/features/lore/lore-filtering';
import { LORE_SEARCH_QUERY_PARAM, readLoreSearchQuery, withLoreSearchQuery } from '@daoyuan/content/lore/routes';
import { workshopListPath } from '@daoyuan/content/wiki-dataset/routes';
import { normalizeSearchQuery } from '@daoyuan/search/query';
import { LoreDirectory, LoreMobileControls } from "./LoreDirectory";
import { LoreSearchResultsPage } from "./LoreDirectoryPages";
import { useLoreSearchIndex } from '@/features/lore/useLoreSearchIndex';
import { LoreSearchNavigationProvider } from '@/features/lore/LoreSearchNavigation';
import { getCatalogSearchProgress } from '@/shared/search/use-catalog-search';
import { rankCatalogSearchItems } from '@daoyuan/search/ranking';
import { CatalogSearchProgressStatus } from '@/shared/search/CatalogSearchControls';
import { replaceCatalogSearchQuery, SearchHighlightProvider, useCatalogLocationSearch } from '@/shared/search/SearchHighlight';
import {
  isLoreEntryRoute,
  isLoreShellPath,
  listedLoreGroups,
  loreEntrySearchKey,
  useLoreSearchAvailable,
  useOpenWorkshopLoreHref,
  type LoreListGroup,
  type LoreSource,
} from './lore-source';

type LoreCatalogShellProps = {
  source: LoreSource;
  /** Every entry of the source, which its search index holds; a Workshop package narrows what is shown. */
  groups: readonly LoreListGroup[];
  children: ReactNode;
};

type LoreSearchState = 'idle' | 'loading' | 'error' | 'ready';

export function LoreCatalogShell({
  source,
  groups,
  children,
}: LoreCatalogShellProps) {
  const t = useTranslations(messages);
  const pathname = publicPathname(usePathname() ?? '');
  const locationSearch = useCatalogLocationSearch();
  const searchAvailable = useLoreSearchAvailable(source);
  const query = useMemo(
    () => (searchAvailable ? readLoreSearchQuery(locationSearch) : ''),
    [locationSearch, searchAvailable],
  );
  const setQuery = useCallback((value: string) => {
    replaceCatalogSearchQuery(value);
  }, []);

  const deferredQuery = useDeferredValue(query);
  const normalizedQuery = normalizeSearchQuery(deferredQuery);
  const isSearching = Boolean(normalizedQuery);
  const isEntryRoute = useMemo(
    () => isLoreEntryRoute(source, pathname),
    [pathname, source],
  );
  const indexedEntries = useMemo(
    () => groups.flatMap((group) => group.entries),
    [groups],
  );
  const listedGroups = useMemo(() => listedLoreGroups(source, groups), [groups, source]);
  const baseEntries = useMemo(
    () => listedGroups.flatMap((group) => group.entries),
    [listedGroups],
  );
  const searchIndex = useLoreSearchIndex(
    source,
    indexedEntries,
    deferredQuery,
    isSearching,
  );
  const searchState: LoreSearchState = !isSearching
    ? 'idle'
    : searchIndex.state.status;
  const filteredEntries = useMemo(
    () => searchIndex.state.status === 'ready'
      ? rankCatalogSearchItems(
        baseEntries,
        searchIndex.state.hits,
        loreEntrySearchKey,
      )
      : baseEntries,
    [baseEntries, searchIndex.state],
  );
  const filteredGroups = useMemo(
    () => searchState === 'ready'
      ? groupRankedLoreEntries(listedGroups, filteredEntries)
      : listedGroups,
    [filteredEntries, listedGroups, searchState],
  );
  const totalCount = baseEntries.length;
  const searchProgress = getCatalogSearchProgress(searchIndex.state);
  const isSearchUpdating = searchProgress === 'updating';
  const showSearchPage = isSearching
    && !isEntryRoute
    && searchState !== 'loading';
  const directoryStatusLabel = searchState === 'loading'
    ? t('loadingLoreSearch')
    : isSearchUpdating
      ? t('updatingSearchResults')
      : searchState === 'error'
        ? t('searchUnavailable')
        : undefined;
  const inlineSearchState = isEntryRoute
    && (searchState === 'loading' || searchState === 'error')
    ? searchState
    : null;
  const searchErrorRecoverable = searchIndex.state.status === 'error'
    && searchIndex.state.recoverable;
  const openWorkshopLoreHref = useOpenWorkshopLoreHref();
  const handleLoreLinkClick = useCallback((event: MouseEvent<HTMLElement>) => {
    followLoreAnchorClick(event, query, source, openWorkshopLoreHref);
  }, [openWorkshopLoreHref, query, source]);
  const retrySearchIndex = searchIndex.retry;

  return (
    <SearchHighlightProvider query={isSearching ? deferredQuery : ''}>
      <article className="c-character-detail__shell c-lore-page__shell" onClickCapture={handleLoreLinkClick}>
        <LoreDirectory
          source={source}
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
            aria-label={t('loreContent')}
          >
            <CatalogSearchProgressStatus
              label={searchProgress && (!isEntryRoute || isSearchUpdating)
                ? directoryStatusLabel
                : undefined}
            />
            {inlineSearchState ? (
              <LoreSearchInlineState
                state={inlineSearchState}
                isRetrying={searchIndex.state.status === 'loading'}
                recoverable={searchErrorRecoverable}
                onRetry={retrySearchIndex}
                onReload={() => window.location.reload()}
              />
            ) : null}
            {showSearchPage ? (
              <LoreSearchResultsPage
                source={source}
                entries={filteredEntries}
                totalCount={totalCount}
                query={deferredQuery}
                state={searchState === 'error' ? 'error' : 'ready'}
                isUpdating={isSearchUpdating}
                errorRecoverable={searchErrorRecoverable}
                isRetrying={searchIndex.state.status === 'loading'}
                onRetry={retrySearchIndex}
                onReload={() => window.location.reload()}
              />
            ) : children}
            <LoreMobileControls
              source={source}
              query={query}
              onQueryChange={setQuery}
              onSearchIntent={searchIndex.preload}
              filteredGroups={filteredGroups}
              searchStatusLabel={directoryStatusLabel}
            />
          </section>
        </LoreSearchNavigationProvider>
      </article>
    </SearchHighlightProvider>
  );
}

function LoreSearchInlineState({
  state,
  isRetrying,
  recoverable,
  onRetry,
  onReload,
}: {
  state: Exclude<LoreSearchState, 'idle' | 'ready'>;
  isRetrying: boolean;
  recoverable: boolean;
  onRetry: () => void;
  onReload: () => void;
}) {
  const t = useTranslations(messages);
  const isError = state === 'error';

  return (
    <div
      className="c-lore-search-state c-lore-search-state--inline"
      role={isError ? 'alert' : 'status'}
      aria-live="polite"
    >
      <strong>{isError ? t('fullTextSearchUnavailable') : t('loadingLoreSearch')}</strong>
      <p>
        {isError
          ? recoverable
            ? t('reloadLoreSearch')
            : t('searchPageMismatch')
          : t('loreSearchLoadingExplanation')}
      </p>
      {isError ? (
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={isRetrying}
          onClick={recoverable ? onRetry : onReload}
        >
          {recoverable
            ? isRetrying ? t('retrying') : t('reload')
            : t('refreshPage')}
        </Button>
      ) : null}
    </div>
  );
}

/**
 * A plain click on a link to a page this shell frames keeps the search query.
 * A link to the Workshop list, whose category and package are query
 * parameters of one stored page, moves there without a request.
 */
function followLoreAnchorClick(
  event: MouseEvent<HTMLElement>,
  query: string,
  source: LoreSource,
  openWorkshopLoreHref: (href: string, history: 'push') => void,
) {
  const preservesQuery = Boolean(query.trim());
  if ((!preservesQuery && source.kind === 'builtin') || event.defaultPrevented || event.button !== 0 || event.metaKey || event.altKey || event.ctrlKey || event.shiftKey) {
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
  if (!isLoreShellPath(source, url.pathname)) return;

  if (preservesQuery && !url.searchParams.has(LORE_SEARCH_QUERY_PARAM)) {
    anchor.setAttribute('href', withLoreSearchQuery(`${url.pathname}${url.search}${url.hash}`, query));
  }
  if (source.kind === 'workshop' && url.pathname === workshopListPath('lore')) {
    event.preventDefault();
    openWorkshopLoreHref(anchor.getAttribute('href')!, 'push');
  }
}
