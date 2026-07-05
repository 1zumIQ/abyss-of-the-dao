'use client';

import { useDeferredValue, useMemo, useState, type ReactNode } from 'react';
import type { VersionKey } from '../config/versions';
import { filterLoreEntries, filterLoreGroups } from '../domain/filterLore';
import { normalizeSearchQuery } from '../domain/searchText';
import type { LoreCategoryGroup } from '../server/lore-data';
import { LoreDirectory, LoreMobileControls } from './LoreDirectory';
import { LoreSearchResultsPage } from './LorePages';

type LoreCatalogShellProps = {
  version: VersionKey;
  groups: LoreCategoryGroup[];
  children: ReactNode;
};

export function LoreCatalogShell({ version, groups, children }: LoreCatalogShellProps) {
  const [query, setQuery] = useState('');
  const deferredQuery = useDeferredValue(query);
  const normalizedQuery = normalizeSearchQuery(deferredQuery);
  const allEntries = useMemo(
    () => groups.flatMap((group) => group.entries),
    [groups],
  );
  const filteredEntries = useMemo(
    () => filterLoreEntries(allEntries, normalizedQuery),
    [allEntries, normalizedQuery],
  );
  const filteredGroups = useMemo(
    () => filterLoreGroups(groups, normalizedQuery),
    [groups, normalizedQuery],
  );
  const totalCount = allEntries.length;
  const isSearching = Boolean(normalizedQuery);

  return (
    <article className="c-character-detail__shell c-lore-page__shell">
      <LoreDirectory
        version={version}
        groups={groups}
        query={query}
        onQueryChange={setQuery}
        normalizedQuery={normalizedQuery}
        filteredGroups={filteredGroups}
        resultCount={filteredEntries.length}
        totalCount={totalCount}
      />
      <section className="c-character-detail__reader-panel c-lore-page__reader" aria-label="设定正文">
        {isSearching ? (
          <LoreSearchResultsPage
            version={version}
            entries={filteredEntries}
            totalCount={totalCount}
            query={deferredQuery}
          />
        ) : children}
        <LoreMobileControls
          version={version}
          query={query}
          onQueryChange={setQuery}
          normalizedQuery={normalizedQuery}
          filteredGroups={filteredGroups}
          resultCount={filteredEntries.length}
          totalCount={totalCount}
        />
      </section>
    </article>
  );
}
