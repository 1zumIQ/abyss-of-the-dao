'use client';

import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { FortuneCategoryId, FortuneData } from '@/modules/catalog/fortune/domain';
import type { VersionKey } from '@/modules/catalog/versioning';

type FortunePageContextValue = {
  version: VersionKey;
  data: FortuneData | null;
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
  initialData: FortuneData;
  children: ReactNode;
};

export function FortunePageProvider({ version, initialData, children }: FortunePageProviderProps) {
  const [data, setData] = useState<FortuneData | null>(null);
  const [selectedCategory, setSelectedCategory] = useState<FortuneCategoryId | 'all'>('all');
  const [selectedFortuneId, setSelectedFortuneId] = useState<number | null>(null);
  const [query, setQuery] = useState('');

  useEffect(() => {
    let active = true;

    Promise.resolve(initialData).then((next) => {
      if (active) setData(next);
    });

    return () => {
      active = false;
    };
  }, [initialData, version]);

  const value = useMemo<FortunePageContextValue>(
    () => ({
      version,
      data,
      selectedCategory,
      setSelectedCategory,
      selectedFortuneId,
      setSelectedFortuneId,
      query,
      setQuery,
    }),
    [version, data, selectedCategory, selectedFortuneId, query],
  );

  return <FortunePageContext.Provider value={value}>{children}</FortunePageContext.Provider>;
}

export function useFortunePage(): FortunePageContextValue {
  const ctx = useContext(FortunePageContext);
  if (!ctx) throw new Error('useFortunePage must be used within FortunePageProvider');
  return ctx;
}
