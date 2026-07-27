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
  const [query, setQueryValue] = useState('');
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

  const selectFortune = useCallback((id: number) => {
    setSelectedFortuneId(id);
    setDescriptionsEnabled(true);
  }, []);

  const setQuery = useCallback((value: string) => {
    setQueryValue(value);
    if (value.trim()) setDescriptionsEnabled(true);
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
    ],
  );

  return <FortunePageContext.Provider value={value}>{children}</FortunePageContext.Provider>;
}

export function useFortunePage(): FortunePageContextValue {
  const ctx = useContext(FortunePageContext);
  if (!ctx) throw new Error('useFortunePage must be used within FortunePageProvider');
  return ctx;
}
