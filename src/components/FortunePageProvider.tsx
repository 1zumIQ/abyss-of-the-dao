'use client';

import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { FortuneCategoryId, FortuneData } from '../domain/fortune';
import type { VersionKey } from '../config/versions';
import { datasetFortuneIndexLoaders } from '../gen/datasets/manifest';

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

export function FortunePageProvider({ version, children }: { version: VersionKey; children: ReactNode }) {
  const [data, setData] = useState<FortuneData | null>(null);
  const [selectedCategory, setSelectedCategory] = useState<FortuneCategoryId | 'all'>('all');
  const [selectedFortuneId, setSelectedFortuneId] = useState<number | null>(null);
  const [query, setQuery] = useState('');

  useEffect(() => {
    let active = true;
    const loader = datasetFortuneIndexLoaders[version];
    if (!loader) return undefined;
    loader()
      .then((next) => {
        if (active) setData(next);
      })
      .catch(() => {
        if (active) setData(null);
      });
    return () => {
      active = false;
    };
  }, [version]);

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
