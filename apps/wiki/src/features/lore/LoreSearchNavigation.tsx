'use client';
import { messages } from './navigation-messages';
import { useTranslations } from '@daoyuan/i18n/react';

import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { listNeighbours } from '@/shared/catalog/list-neighbours';
import { DetailBottomNavigation } from '@/shared/shell/DetailBottomNavigation';
import { withCatalogSearchQuery } from '@/shared/search/search-query';
import { loreEntryView, type LoreEntrySource } from './lore-entry';
import { loreEntryHref, type LoreListEntry } from './lore-source';

type LoreSearchNavigationValue = {
  isActive: boolean;
  entries: readonly LoreListEntry[];
  query: string;
};

const LoreSearchNavigationContext = createContext<LoreSearchNavigationValue | null>(null);

export function LoreSearchNavigationProvider({
  isActive,
  entries,
  query,
  children,
}: LoreSearchNavigationValue & {
  children: ReactNode;
}) {
  const value = useMemo(
    () => ({ isActive, entries, query }),
    [entries, isActive, query],
  );

  return (
    <LoreSearchNavigationContext.Provider value={value}>
      {children}
    </LoreSearchNavigationContext.Provider>
  );
}

/** The entries before and after the page's entry: its neighbours in its list, or in the shell's search results. */
export function LoreEntryBottomNavigation({
  source,
  previousEntry,
  nextEntry,
}: {
  source: LoreEntrySource;
  previousEntry: LoreListEntry | null;
  nextEntry: LoreListEntry | null;
}) {
  const t = useTranslations(messages);
  const searchNavigation = useContext(LoreSearchNavigationContext);
  const entryId = loreEntryView(source).id;
  const navigation = useMemo(() => {
    if (!searchNavigation?.isActive) {
      return {
        previousEntry,
        nextEntry,
        searchQuery: '',
      };
    }

    const currentIndex = searchNavigation.entries.findIndex((candidate) => candidate.id === entryId);
    if (currentIndex === -1) {
      const firstEntry = searchNavigation.entries[0] ?? null;
      const lastEntry = searchNavigation.entries.length > 1
        ? searchNavigation.entries[searchNavigation.entries.length - 1]
        : null;

      return {
        previousEntry: lastEntry,
        nextEntry: firstEntry,
        searchQuery: searchNavigation.query,
      };
    }

    const { previous, next } = listNeighbours(searchNavigation.entries, currentIndex);
    return { previousEntry: previous, nextEntry: next, searchQuery: searchNavigation.query };
  }, [entryId, nextEntry, previousEntry, searchNavigation]);

  const neighbour = (target: LoreListEntry | null | undefined) => {
    if (!target) return null;
    const href = loreEntryHref(source, target);
    return {
      name: target.title,
      href: navigation.searchQuery ? withCatalogSearchQuery(href, navigation.searchQuery) : href,
    };
  };

  return (
    <DetailBottomNavigation
      label={t('loreEntryNavigation')}
      previousLabel={t('previousEntry')}
      nextLabel={t('nextEntry')}
      noneLabel={t('none')}
      previous={neighbour(navigation.previousEntry)}
      next={neighbour(navigation.nextEntry)}
    />
  );
}
