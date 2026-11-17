'use client';
import { messages } from './navigation-messages';
import { useTranslations } from '@daoyuan/i18n/react';

import { createContext, useContext, useMemo, type ReactNode } from 'react';
import type { Route } from 'next';
import { IntentPrefetchLink } from '@daoyuan/ui/intent-prefetch-link';
import { withLoreSearchQuery } from '@daoyuan/content/lore/routes';
import { loreEntryHref, loreEntryView, type LoreEntrySource, type LoreListEntry } from './lore-source';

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

    return {
      previousEntry: currentIndex > 0 ? searchNavigation.entries[currentIndex - 1] : null,
      nextEntry: currentIndex < searchNavigation.entries.length - 1
        ? searchNavigation.entries[currentIndex + 1]
        : null,
      searchQuery: searchNavigation.query,
    };
  }, [entryId, nextEntry, previousEntry, searchNavigation]);

  if (!navigation.previousEntry && !navigation.nextEntry) return null;

  const entryHref = (target: LoreListEntry) => (
    navigation.searchQuery
      ? withLoreSearchQuery(loreEntryHref(source, target), navigation.searchQuery)
      : loreEntryHref(source, target)
  );

  return (
    <div className="c-character-detail__bottom-nav" role="navigation" aria-label={t('loreEntryNavigation')}>
      {navigation.previousEntry ? (
        <IntentPrefetchLink
          href={entryHref(navigation.previousEntry) as Route}
          prefetchMode="full"
          className="c-character-detail__bottom-nav-btn c-character-detail__bottom-nav-btn--prev"
        >
          <span className="c-character-detail__bottom-nav-label">{t('previousEntry')}</span>
          <span className="c-character-detail__bottom-nav-name">{navigation.previousEntry.title}</span>
        </IntentPrefetchLink>
      ) : (
        <div className="c-character-detail__bottom-nav-btn c-character-detail__bottom-nav-btn--disabled">
          <span className="c-character-detail__bottom-nav-label">{t('previousEntry')}</span>
          <span className="c-character-detail__bottom-nav-name">{t('none')}</span>
        </div>
      )}
      {navigation.nextEntry ? (
        <IntentPrefetchLink
          href={entryHref(navigation.nextEntry) as Route}
          prefetchMode="full"
          className="c-character-detail__bottom-nav-btn c-character-detail__bottom-nav-btn--next"
        >
          <span className="c-character-detail__bottom-nav-label">{t('nextEntry')}</span>
          <span className="c-character-detail__bottom-nav-name">{navigation.nextEntry.title}</span>
        </IntentPrefetchLink>
      ) : (
        <div className="c-character-detail__bottom-nav-btn c-character-detail__bottom-nav-btn--disabled">
          <span className="c-character-detail__bottom-nav-label">{t('nextEntry')}</span>
          <span className="c-character-detail__bottom-nav-name">{t('none')}</span>
        </div>
      )}
    </div>
  );
}
