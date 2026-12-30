'use client';

import { messages } from "./messages";
import { useTranslations } from '@daoyuan/i18n/react';

import {
  useCallback,
  useDeferredValue,
  useMemo,
  type MouseEvent,
  type ReactNode,
} from 'react';
import { Button } from '@daoyuan/ui/button';
import { groupRankedLoreEntries } from '@/features/lore/lore-filtering';
import { CATALOG_SEARCH_QUERY_PARAM, readCatalogSearchQuery, withCatalogSearchQuery } from '@/shared/search/search-query';
import { workshopListPath } from '@daoyuan/content/wiki-dataset/routes';
import { normalizeSearchQuery } from '@daoyuan/search/query';
import { LoreDirectory, LoreMobileControls } from "./LoreDirectory";
import { LoreSearchResultsPage } from "./LoreDirectoryPages";
import { useLoreSearchIndex } from '@/features/lore/useLoreSearchIndex';
import { LoreSearchNavigationProvider } from '@/features/lore/LoreSearchNavigation';
import {
  isCurrentDocumentLocation,
  regionAnchorClickTarget,
  useRegionNavigation,
} from '@/shared/shell/region-navigation';
import { ReaderPendingSkeleton, RegionPendingOverlay } from '@/shared/shell/RegionPendingOverlay';
import { LoreShellNavigationContext } from './lore-shell-navigation';
import { getCatalogSearchProgress } from '@/shared/search/use-catalog-search';
import { createCatalogSearchRanker } from '@daoyuan/search/ranking';
import { CatalogSearchProgressStatus } from '@/shared/search/CatalogSearchControls';
import { usePreloadSearchMarks } from '@/shared/terms/use-preload-search-marks';
import { replaceCatalogSearchQuery, SearchHighlightProvider, useCatalogLocationSearch } from '@/shared/search/SearchHighlight';
import {
  isLoreShellPath,
  listedLoreGroups,
  loreEntrySearchKey,
  useLoreLocation,
  useLoreSearchAvailable,
  useOpenWorkshopLoreHref,
  type LoreListGroup,
  type LoreSource,
} from './lore-source';
import type { WorkshopLoreDirectoryNotice } from './useWorkshopLoreDirectory';

type LoreCatalogShellProps = {
  source: LoreSource;
  /** Every entry of the source, which its search index holds; a Workshop package narrows what is shown. */
  groups: readonly LoreListGroup[];
  entryTitle?: string;
  /** Why a page that loads its directory in the browser has none to show yet. */
  directoryNotice?: WorkshopLoreDirectoryNotice | null;
  children: ReactNode;
};

type LoreSearchState = 'idle' | 'loading' | 'error' | 'ready';

export function LoreCatalogShell({
  source,
  groups,
  entryTitle,
  directoryNotice = null,
  children,
}: LoreCatalogShellProps) {
  const t = useTranslations(messages);
  const locationSearch = useCatalogLocationSearch();
  const searchAvailable = useLoreSearchAvailable(source);
  const query = useMemo(
    () => (searchAvailable ? readCatalogSearchQuery(locationSearch) : ''),
    [locationSearch, searchAvailable],
  );
  const setQuery = useCallback((value: string) => {
    replaceCatalogSearchQuery(value);
  }, []);

  const deferredQuery = useDeferredValue(query);
  const normalizedQuery = normalizeSearchQuery(deferredQuery);
  const isSearching = Boolean(normalizedQuery);
  usePreloadSearchMarks(isSearching);
  const indexedEntries = useMemo(
    () => groups.flatMap((group) => group.entries),
    [groups],
  );
  const listedGroups = useMemo(() => listedLoreGroups(source, groups), [groups, source]);
  const currentRoute = useLoreLocation(source, listedGroups, entryTitle);
  const isEntryRoute = currentRoute.entryId !== undefined;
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
  const rankEntries = useMemo(
    () => createCatalogSearchRanker(baseEntries, loreEntrySearchKey),
    [baseEntries],
  );
  const filteredEntries = useMemo(
    () => searchIndex.state.status === 'ready'
      ? rankEntries(searchIndex.state.hits)
      : baseEntries,
    [baseEntries, rankEntries, searchIndex.state],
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
  const directoryStatusLabel = directoryNotice
    ? t(directoryNotice.state === 'loading' ? 'loadingLoreDirectory' : 'loreDirectoryUnavailable')
    : searchState === 'loading'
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
  const { pending: isNavigating, push: pushLoreHref } = useRegionNavigation();
  const handleLoreLinkClick = useCallback((event: MouseEvent<HTMLElement>) => {
    followLoreAnchorClick(event, query, source, openWorkshopLoreHref, pushLoreHref);
  }, [openWorkshopLoreHref, pushLoreHref, query, source]);
  const retrySearchIndex = searchIndex.retry;

  return (
    <LoreShellNavigationContext.Provider value={pushLoreHref}>
    <SearchHighlightProvider query={isSearching ? deferredQuery : ''}>
      <article className="c-character-detail__shell c-lore-page__shell" onClickCapture={handleLoreLinkClick}>
        <LoreDirectory
          source={source}
          currentRoute={currentRoute}
          query={query}
          onQueryChange={setQuery}
          onSearchIntent={searchIndex.preload}
          normalizedQuery={normalizedQuery}
          filteredGroups={filteredGroups}
          resultCount={filteredEntries.length}
          totalCount={totalCount}
          searchStatusLabel={directoryStatusLabel}
          directoryNotice={directoryNotice}
        />
        <LoreSearchNavigationProvider
          isActive={searchState === 'ready'}
          entries={filteredEntries}
          query={deferredQuery}
        >
          <section
            className="c-character-detail__reader-panel c-lore-page__reader"
            aria-label={t('loreContent')}
            aria-busy={isNavigating || undefined}
          >
            {isNavigating ? (
              <RegionPendingOverlay>
                <ReaderPendingSkeleton />
              </RegionPendingOverlay>
            ) : null}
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
              currentRoute={currentRoute}
              query={query}
              onQueryChange={setQuery}
              onSearchIntent={searchIndex.preload}
              filteredGroups={filteredGroups}
              searchStatusLabel={directoryStatusLabel}
              directoryNotice={directoryNotice}
            />
          </section>
        </LoreSearchNavigationProvider>
      </article>
    </SearchHighlightProvider>
    </LoreShellNavigationContext.Provider>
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
 * A plain click on a link to a page this shell frames navigates in the shell's
 * transition, so the reader shows its pending state while the directory stays
 * in place, and keeps the search query. A Link navigates to its own `href`
 * prop, so the shell pushes the rewritten target itself. A link to the
 * Workshop list, whose category and package are query parameters of one
 * stored page, moves there without a request.
 */
function followLoreAnchorClick(
  event: MouseEvent<HTMLElement>,
  query: string,
  source: LoreSource,
  openWorkshopLoreHref: (href: string, history: 'push') => void,
  pushLoreHref: (href: string) => void,
) {
  const target = regionAnchorClickTarget(event);
  if (!target) return;
  const { anchor, url, pathname } = target;
  if (!isLoreShellPath(source, pathname)) return;

  if (query.trim() && !url.searchParams.has(CATALOG_SEARCH_QUERY_PARAM)) {
    anchor.setAttribute('href', withCatalogSearchQuery(`${url.pathname}${url.search}${url.hash}`, query));
  }
  const href = anchor.getAttribute('href')!;
  if (source.kind === 'workshop' && pathname === workshopListPath('lore')) {
    event.preventDefault();
    openWorkshopLoreHref(href, 'push');
    return;
  }
  if (isCurrentDocumentLocation(new URL(href, window.location.href))) return;
  event.preventDefault();
  pushLoreHref(href);
}
