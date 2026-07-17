'use client';

import { createContext, useContext, useMemo, useState, type ReactNode } from 'react';
import type { DatasetFortuneIndex } from '@daoyuan/catalog-data/artifacts';
import type { FortuneCategoryId } from '@daoyuan/catalog/fortune/domain';
import type { VersionKey } from '@daoyuan/catalog/versioning';

type FortunePageContextValue = {
  version: VersionKey;
  data: DatasetFortuneIndex;
  selectedCategory: FortuneCategoryId | 'all';
  setSelectedCategory: (value: FortuneCategoryId | 'all') => void;
  selectedFortuneId: number | null;
  setSelectedFortuneId: (value: number | null) => void;
  query: string;
  setQuery: (value: string) => void;
};

const FortunePageContext = createContext<FortunePageContextValue | null>(null);

type FortunePageProviderProps = {
  version: VersionKey;
  initialData: DatasetFortuneIndex;
  children: ReactNode;
};

export function FortunePageProvider({ version, initialData, children }: FortunePageProviderProps) {
  const [selectedCategory, setSelectedCategory] = useState<FortuneCategoryId | 'all'>('all');
  const [selectedFortuneId, setSelectedFortuneId] = useState<number | null>(null);
  const [query, setQuery] = useState('');

  const value = useMemo<FortunePageContextValue>(
    () => ({
      version,
      data: initialData,
      selectedCategory,
      setSelectedCategory,
      selectedFortuneId,
      setSelectedFortuneId,
      query,
      setQuery,
    }),
    [version, initialData, selectedCategory, selectedFortuneId, query],
  );

  return <FortunePageContext.Provider value={value}>{children}</FortunePageContext.Provider>;
}

export function useFortunePage(): FortunePageContextValue {
  const ctx = useContext(FortunePageContext);
  if (!ctx) throw new Error('useFortunePage must be used within FortunePageProvider');
  return ctx;
}
