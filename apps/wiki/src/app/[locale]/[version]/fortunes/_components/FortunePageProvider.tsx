'use client';

import {
  createContext,
  useCallback,
  useContext,
  useDeferredValue,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { fortuneSearchKey } from '@daoyuan/content/search/keys';
import type { FortuneCategoryId } from '@daoyuan/content/fortune/domain';
import type { VersionKey } from '@daoyuan/content/versioning';
import type { FortuneSummaryData } from '@/features/fortune/contracts';
import { useFortuneDescriptions, type FortuneDescriptionsState } from '@/app/[locale]/[version]/fortunes/_components/use-fortune-descriptions';
import {
  useCatalogSearch,
  type CatalogSearchState,
} from '@/shared/search/use-catalog-search';
import { normalizeSearchQuery } from '@daoyuan/search/query';
import { readCatalogSearchQuery } from '@/shared/search/search-query';
import { replaceCatalogSearchQuery, SearchHighlightProvider, useCatalogLocationSearch } from '@/shared/search/SearchHighlight';

type FortunePageContextValue = {
  version: VersionKey;
  data: FortuneSummaryData;
  selectedCategory: FortuneCategoryId | 'all';
  setSelectedCategory: (value: FortuneCategoryId | 'all') => void;
  selectedFortuneId: number | null;
  selectFortune: (id: number) => void;
  /** The query results and highlights follow: deferred behind typing. */
  searchQuery: string;
  /** Clears the query and the category. */
  resetFilters: () => void;
  /** What the search fields suggest: a version with companion fortunes also finds those. */
  searchPlaceholder: 'companionSearch' | 'searchFortunesPlaceholder';
  descriptions: FortuneDescriptionsState;
  preloadDescriptions: () => void;
  retryDescriptions: () => void;
  search: CatalogSearchState;
  preloadSearch: () => void;
  retrySearch: () => void;
};

type FortuneSearchInputValue = Readonly<{
  /** The URL's query as typed, for the search fields. */
  query: string;
  setQuery: (value: string) => void;
}>;

const FortunePageContext = createContext<FortunePageContextValue | null>(null);
// The typed query is its own context: a keystroke re-renders the search
// fields at once and the page's results only for the deferred query.
const FortuneSearchInputContext = createContext<FortuneSearchInputValue | null>(null);

type FortunePageProviderProps = {
  version: VersionKey;
  initialData: FortuneSummaryData;
  children: ReactNode;
};

export function FortunePageProvider({ version, initialData, children }: FortunePageProviderProps) {
  const [selectedCategory, setSelectedCategory] = useState<FortuneCategoryId | 'all'>('all');
  const [selectedFortuneId, setSelectedFortuneId] = useState<number | null>(null);
  const locationSearch = useCatalogLocationSearch();
  const query = useMemo(
    () => readCatalogSearchQuery(locationSearch),
    [locationSearch],
  );
  const [descriptionsEnabled, setDescriptionsEnabled] = useState(false);
  const fortuneIds = useMemo(
    () => initialData.fortunes.map((fortune) => fortune.id),
    [initialData.fortunes],
  );
  const {
    state: descriptions,
    preload: preloadDescriptions,
    retry: retryDescriptions,
  } = useFortuneDescriptions({
    version,
    revision: initialData.descriptionsRevision,
    expectedFortuneIds: fortuneIds,
    enabled: descriptionsEnabled,
  });
  const expectedSearchKeys = useMemo(
    () => fortuneIds.map(fortuneSearchKey),
    [fortuneIds],
  );
  const searchQuery = useDeferredValue(query);
  const searchActive = normalizeSearchQuery(searchQuery).length > 0;
  const {
    state: search,
    preload: preloadSearch,
    retry: retrySearch,
  } = useCatalogSearch({
    identity: {
      sourceVersion: version,
      scope: 'fortunes',
    },
    expectedKeys: expectedSearchKeys,
    query: searchQuery,
    enabled: searchActive,
  });

  const selectFortune = useCallback((id: number) => {
    setSelectedFortuneId(id);
    setDescriptionsEnabled(true);
  }, []);

  const setQuery = useCallback((value: string) => {
    replaceCatalogSearchQuery(value);
  }, []);

  const resetFilters = useCallback(() => {
    replaceCatalogSearchQuery('');
    setSelectedCategory('all');
  }, []);
  const { tiandao, jiuqi } = initialData.stats.byCategory;
  const searchPlaceholder = tiandao || jiuqi ? 'companionSearch' : 'searchFortunesPlaceholder';

  const value = useMemo<FortunePageContextValue>(
    () => ({
      version,
      data: initialData,
      selectedCategory,
      setSelectedCategory,
      selectedFortuneId,
      selectFortune,
      searchQuery,
      resetFilters,
      searchPlaceholder,
      descriptions,
      preloadDescriptions,
      retryDescriptions,
      search,
      preloadSearch,
      retrySearch,
    }),
    [
      version,
      initialData,
      selectedCategory,
      selectedFortuneId,
      selectFortune,
      searchQuery,
      resetFilters,
      searchPlaceholder,
      descriptions,
      preloadDescriptions,
      retryDescriptions,
      search,
      preloadSearch,
      retrySearch,
    ],
  );

  const searchInput = useMemo<FortuneSearchInputValue>(() => ({ query, setQuery }), [query, setQuery]);

  return (
    <FortunePageContext.Provider value={value}>
      <FortuneSearchInputContext.Provider value={searchInput}>
        <SearchHighlightProvider query={searchQuery}>
          {children}
        </SearchHighlightProvider>
      </FortuneSearchInputContext.Provider>
    </FortunePageContext.Provider>
  );
}

export function useFortunePage(): FortunePageContextValue {
  const ctx = useContext(FortunePageContext);
  if (!ctx) throw new Error('useFortunePage must be used within FortunePageProvider');
  return ctx;
}

export function useFortuneSearchInput(): FortuneSearchInputValue {
  const ctx = useContext(FortuneSearchInputContext);
  if (!ctx) throw new Error('useFortuneSearchInput must be used within FortunePageProvider');
  return ctx;
}
