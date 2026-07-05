'use client';

import { createContext, useContext, useMemo, type ReactNode } from 'react';
import type { VersionKey } from '../config/versions';
import type { LoreRecord } from '../domain/lore';
import { loreEntryPath } from '../domain/loreRoute';
import { withLoreSearchQuery } from '../domain/loreSearchRoute';
import type { LoreIndexEntry } from '../server/lore-data';

type LoreSearchNavigationValue = {
  isActive: boolean;
  entries: readonly LoreIndexEntry[];
  query: string;
};

type LoreEntryNavigationTarget = Pick<LoreRecord, 'id' | 'category' | 'title'>;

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

export function LoreEntryBottomNavigation({
  version,
  entry,
  previousEntry,
  nextEntry,
}: {
  version: VersionKey;
  entry: LoreEntryNavigationTarget;
  previousEntry: LoreIndexEntry | null;
  nextEntry: LoreIndexEntry | null;
}) {
  const searchNavigation = useContext(LoreSearchNavigationContext);
  const navigation = useMemo(() => {
    if (!searchNavigation?.isActive) {
      return {
        previousEntry,
        nextEntry,
        searchQuery: '',
      };
    }

    const currentIndex = searchNavigation.entries.findIndex((candidate) => candidate.id === entry.id);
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

    return {
      previousEntry: currentIndex > 0 ? searchNavigation.entries[currentIndex - 1] : null,
      nextEntry: currentIndex < searchNavigation.entries.length - 1
        ? searchNavigation.entries[currentIndex + 1]
        : null,
      searchQuery: searchNavigation.query,
    };
  }, [entry.id, nextEntry, previousEntry, searchNavigation]);

  if (!navigation.previousEntry && !navigation.nextEntry) return null;

  const entryHref = (target: LoreEntryNavigationTarget) => (
    navigation.searchQuery
      ? withLoreSearchQuery(loreEntryPath(version, target), navigation.searchQuery)
      : loreEntryPath(version, target)
  );

  return (
    <div className="c-character-detail__bottom-nav" role="navigation" aria-label="词条导航">
      {navigation.previousEntry ? (
        <a
          href={entryHref(navigation.previousEntry)}
          className="c-character-detail__bottom-nav-btn c-character-detail__bottom-nav-btn--prev"
        >
          <span className="c-character-detail__bottom-nav-label">上一条</span>
          <span className="c-character-detail__bottom-nav-name">{navigation.previousEntry.title}</span>
        </a>
      ) : (
        <div className="c-character-detail__bottom-nav-btn c-character-detail__bottom-nav-btn--disabled">
          <span className="c-character-detail__bottom-nav-label">上一条</span>
          <span className="c-character-detail__bottom-nav-name">无</span>
        </div>
      )}
      {navigation.nextEntry ? (
        <a
          href={entryHref(navigation.nextEntry)}
          className="c-character-detail__bottom-nav-btn c-character-detail__bottom-nav-btn--next"
        >
          <span className="c-character-detail__bottom-nav-label">下一条</span>
          <span className="c-character-detail__bottom-nav-name">{navigation.nextEntry.title}</span>
        </a>
      ) : (
        <div className="c-character-detail__bottom-nav-btn c-character-detail__bottom-nav-btn--disabled">
          <span className="c-character-detail__bottom-nav-label">下一条</span>
          <span className="c-character-detail__bottom-nav-name">无</span>
        </div>
      )}
    </div>
  );
}
