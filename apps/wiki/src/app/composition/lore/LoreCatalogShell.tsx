'use client';

import { publicPathname } from '@daoyuan/i18n/routing';
import { messages } from '@/app/composition/lore/messages';
import { useTranslations } from '@daoyuan/i18n/react';

import {
  useCallback,
  useDeferredValue,
  useMemo,
  type MouseEvent,
  type ReactNode,
} from 'react';
import { usePathname } from 'next/navigation';
import type { VersionKey } from '@daoyuan/catalog/versioning';
import { PillButton } from '@/shared/ui/PillButton';
import {
  groupRankedLoreEntries,
} from './lore-filtering';
import { LORE_SEARCH_QUERY_PARAM, readLoreSearchQuery, withLoreSearchQuery } from '@daoyuan/catalog/lore/routes';
import { normalizeSearchQuery } from '@daoyuan/search/query';
import type { LoreCategoryGroup } from '@daoyuan/catalog/lore/domain';
import { LoreDirectory, LoreMobileControls } from './LoreDirectory';
import { LoreSearchResultsPage } from './LoreDirectoryPages';
import { useLoreSearchIndex } from '@/modules/catalog/lore/client';
import { LoreSearchNavigationProvider } from '@/modules/catalog/lore/ui/LoreSearchNavigation';
import { getCatalogSearchProgress } from '@/modules/catalog/search/client/use-catalog-search';
import { rankCatalogSearchItems } from '@/modules/catalog/search/core/ranking';
import { CatalogSearchProgressStatus } from '@/shared/ui/CatalogSearchControls';
import {
  replaceCatalogSearchQuery,
  SearchHighlightProvider,
  useCatalogLocationSearch,
} from '@/shared/ui/SearchHighlight';

type LoreCatalogShellProps = {
  version: VersionKey;
  generatedAt: string;
  groups: LoreCategoryGroup[];
  children: ReactNode;
};

type LoreSearchState = 'idle' | 'loading' | 'error' | 'ready';

export function LoreCatalogShell({
  version,
  generatedAt,
  groups,
  children,
}: LoreCatalogShellProps) {
  const t = useTranslations(messages);
  const pathname = publicPathname(usePathname() ?? '');
  const locationSearch = useCatalogLocationSearch();
  const query = useMemo(
    () => readLoreSearchQuery(locationSearch),
    [locationSearch],
  );
  const setQuery = useCallback((value: string) => {
    replaceCatalogSearchQuery(value);
  }, []);

  const deferredQuery = useDeferredValue(query);
  const normalizedQuery = normalizeSearchQuery(deferredQuery);
  const isSearching = Boolean(normalizedQuery);
  const isEntryRoute = useMemo(
    () => isLoreEntryPath(pathname),
    [pathname],
  );
  const baseEntries = useMemo(
    () => groups.flatMap((group) => group.entries),
    [groups],
  );
  const expectedEntryIds = useMemo(
    () => baseEntries.map((entry) => entry.id),
    [baseEntries],
  );
  const searchIndex = useLoreSearchIndex(
    version,
    generatedAt,
    expectedEntryIds,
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
        (entry) => `lore:${entry.id}`,
      )
      : baseEntries,
    [baseEntries, searchIndex.state],
  );
  const filteredGroups = useMemo(
    () => searchState === 'ready'
      ? groupRankedLoreEntries(groups, filteredEntries)
      : groups,
    [filteredEntries, groups, searchState],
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
  const handleLoreLinkClick = useCallback((event: MouseEvent<HTMLElement>) => {
    preserveLoreSearchOnAnchorClick(event, query, version);
  }, [query, version]);
  const retrySearchIndex = searchIndex.retry;

  return (
    <SearchHighlightProvider query={isSearching ? deferredQuery : ''}>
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
                version={version}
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
        <PillButton
          type="button"
          variant="outline"
          size="sm"
          disabled={isRetrying}
          onClick={recoverable ? onRetry : onReload}
        >
          {recoverable
            ? isRetrying ? t('retrying') : t('reload')
            : t('refreshPage')}
        </PillButton>
      ) : null}
    </div>
  );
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
