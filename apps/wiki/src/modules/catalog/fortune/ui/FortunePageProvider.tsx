'use client';

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import type { FortuneCategoryId } from '@daoyuan/catalog/fortune/domain';
import type { VersionKey } from '@daoyuan/catalog/versioning';
import type { FortuneSummaryData } from '@/modules/catalog/fortune/contracts';
import {
  useFortuneDescriptions,
  type FortuneDescriptionsState,
} from '@/modules/catalog/fortune/client';
import {
  useCatalogSearch,
  type CatalogSearchState,
} from '@/modules/catalog/search/client/use-catalog-search';
import { normalizeSearchQuery } from '@daoyuan/search/query';
import {
  replaceCatalogSearchQuery,
  SearchHighlightProvider,
  useCatalogLocationSearch,
} from '@/shared/ui/SearchHighlight';

type FortunePageContextValue = {
  version: VersionKey;
  data: FortuneSummaryData;
  selectedCategory: FortuneCategoryId | 'all';
  setSelectedCategory: (value: FortuneCategoryId | 'all') => void;
  selectedFortuneId: number | null;
  selectFortune: (id: number) => void;
  query: string;
  setQuery: (value: string) => void;
  descriptions: FortuneDescriptionsState;
  preloadDescriptions: () => void;
  retryDescriptions: () => void;
  search: CatalogSearchState;
  preloadSearch: () => void;
  retrySearch: () => void;
};

const FortunePageContext = createContext<FortunePageContextValue | null>(null);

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
    () => new URLSearchParams(locationSearch).get('q') ?? '',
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
    generatedAt: initialData.generatedAt,
    revision: initialData.descriptionsRevision,
    expectedFortuneIds: fortuneIds,
    enabled: descriptionsEnabled,
  });
  const expectedSearchKeys = useMemo(
    () => fortuneIds.map((id) => `fortune:${id}`),
    [fortuneIds],
  );
  const searchActive = normalizeSearchQuery(query).length > 0;
  const {
    state: search,
    preload: preloadSearch,
    retry: retrySearch,
  } = useCatalogSearch({
    identity: {
      sourceVersion: version,
      generatedAt: initialData.generatedAt,
      scope: 'fortunes',
    },
    expectedKeys: expectedSearchKeys,
    query,
    enabled: searchActive,
  });

  const selectFortune = useCallback((id: number) => {
    setSelectedFortuneId(id);
    setDescriptionsEnabled(true);
  }, []);

  const setQuery = useCallback((value: string) => {
    replaceCatalogSearchQuery(value);
  }, []);

  const value = useMemo<FortunePageContextValue>(
    () => ({
      version,
      data: initialData,
      selectedCategory,
      setSelectedCategory,
      selectedFortuneId,
      selectFortune,
      query,
      setQuery,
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
      query,
      setQuery,
      descriptions,
      preloadDescriptions,
      retryDescriptions,
      search,
      preloadSearch,
      retrySearch,
    ],
  );

  return (
    <FortunePageContext.Provider value={value}>
      <SearchHighlightProvider query={query}>
        {children}
      </SearchHighlightProvider>
    </FortunePageContext.Provider>
  );
}

export function useFortunePage(): FortunePageContextValue {
  const ctx = useContext(FortunePageContext);
  if (!ctx) throw new Error('useFortunePage must be used within FortunePageProvider');
  return ctx;
}
