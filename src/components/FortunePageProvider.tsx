'use client';

import { createContext, useContext, useMemo, useState, type ReactNode } from 'react';
import type { FortuneCategoryId } from '../domain/fortune';

type FortunePageContextValue = {
  selectedCategory: FortuneCategoryId | 'all';
  setSelectedCategory: (value: FortuneCategoryId | 'all') => void;
  selectedFortuneId: number | null;
  setSelectedFortuneId: (value: number | null) => void;
  query: string;
  setQuery: (value: string) => void;
};

const FortunePageContext = createContext<FortunePageContextValue | null>(null);

export function FortunePageProvider({ children }: { children: ReactNode }) {
  const [selectedCategory, setSelectedCategory] = useState<FortuneCategoryId | 'all'>('all');
  const [selectedFortuneId, setSelectedFortuneId] = useState<number | null>(null);
  const [query, setQuery] = useState('');
  const value = useMemo<FortunePageContextValue>(
    () => ({ selectedCategory, setSelectedCategory, selectedFortuneId, setSelectedFortuneId, query, setQuery }),
    [selectedCategory, selectedFortuneId, query],
  );
  return <FortunePageContext.Provider value={value}>{children}</FortunePageContext.Provider>;
}

export function useFortunePage(): FortunePageContextValue {
  const ctx = useContext(FortunePageContext);
  if (!ctx) throw new Error('useFortunePage must be used within FortunePageProvider');
  return ctx;
}
