'use client';

import { useDeferredValue, useMemo, useState } from 'react';
import { usePathname } from 'next/navigation';
import { VERSION_LABELS, type VersionKey } from '../config/versions';
import type { LoreCategory } from '../domain/lore';
import { decodeLoreRouteSegment, loreCategoryPath, loreEntryPath, loreIndexPath, parseLoreEntrySlug } from '../domain/loreRoute';
import { withLoreSearchQuery } from '../domain/loreSearchRoute';
import { filterLoreGroups } from '../domain/filterLore';
import { normalizeSearchQuery } from '../domain/searchText';
import type { LoreCategoryGroup } from '../server/lore-data';
import { CatalogMobileToolbar, CatalogSearchField, CatalogStickyPanel } from './CatalogSearchControls';
import { IntentPrefetchLink } from './IntentPrefetchLink';
import { Badge } from './ui/badge';
import { Button } from './ui/button';
import { SheetClose } from './ui/sheet';

type LoreDirectoryProps = {
  version: VersionKey;
  groups: LoreCategoryGroup[];
  query?: string;
  onQueryChange?: (value: string) => void;
  normalizedQuery?: string;
  filteredGroups?: LoreCategoryGroup[];
  resultCount?: number;
  totalCount?: number;
};

type LoreMobileControlsProps = {
  version: VersionKey;
  query: string;
  onQueryChange: (value: string) => void;
  normalizedQuery: string;
  filteredGroups: LoreCategoryGroup[];
  resultCount: number;
  totalCount: number;
};

export function LoreDirectory({
  version,
  groups,
  query,
  onQueryChange,
  normalizedQuery: controlledNormalizedQuery,
  filteredGroups: controlledFilteredGroups,
  resultCount: controlledResultCount,
  totalCount: controlledTotalCount,
}: LoreDirectoryProps) {
  const pathname = usePathname();
  const currentRoute = currentLoreRoute(pathname ?? '');
  const [localQuery, setLocalQuery] = useState('');
  const currentQuery = query ?? localQuery;
  const setCurrentQuery = onQueryChange ?? setLocalQuery;
  const deferredQuery = useDeferredValue(currentQuery);
  const normalizedQuery = controlledNormalizedQuery ?? normalizeSearchQuery(deferredQuery);
  const computedFilteredGroups = useMemo(
    () => filterLoreDirectoryGroups(groups, normalizedQuery),
    [groups, normalizedQuery],
  );
  const filteredGroups = controlledFilteredGroups ?? computedFilteredGroups;
  const computedTotalCount = useMemo(
    () => groups.reduce((sum, group) => sum + group.count, 0),
    [groups],
  );
  const totalCount = controlledTotalCount ?? computedTotalCount;
  const computedResultCount = useMemo(
    () => filteredGroups.reduce((sum, group) => sum + group.count, 0),
    [filteredGroups],
  );
  const resultCount = controlledResultCount ?? computedResultCount;
  const statusLabel = normalizedQuery ? `${resultCount} / ${totalCount} 条` : VERSION_LABELS[version];

  return (
    <aside className="c-character-detail__portrait-panel c-lore-directory c-lore-directory--desktop">
      <div className="c-lore-directory__heading">
        <span>设定目录</span>
        <small>{statusLabel}</small>
      </div>
      <CatalogSearchField
        label="搜索设定"
        value={currentQuery}
        onValueChange={setCurrentQuery}
        placeholder="搜索标题、关键词、正文"
        className="c-lore-directory__search"
      />
      <LoreDirectoryList
        version={version}
        groups={filteredGroups}
        currentCategory={currentRoute.category}
        currentEntryId={currentRoute.entryId}
        isSearching={Boolean(normalizedQuery)}
        searchQuery={currentQuery}
      />
    </aside>
  );
}

export function LoreMobileControls({
  version,
  query,
  onQueryChange,
  normalizedQuery,
  filteredGroups,
  resultCount,
  totalCount,
}: LoreMobileControlsProps) {
  const pathname = usePathname();
  const currentRoute = currentLoreRoute(pathname ?? '');
  const mobileStatus = normalizedQuery ? (
    <Badge variant="outline">{`${resultCount} / ${totalCount} 条`}</Badge>
  ) : null;

  return (
    <CatalogStickyPanel label="移动设定目录控制" className="c-lore-page__mobile-controls">
      <CatalogMobileToolbar
        query={query}
        onQueryChange={onQueryChange}
        searchLabel="搜索设定"
        searchPlaceholder="搜索标题、关键词、正文"
        filterLabel="筛选"
        activeFilterCount={currentRoute.category ? 1 : 0}
        status={mobileStatus}
        className="c-lore-page__mobile-toolbar"
        searchClassName="c-lore-page__mobile-search"
        filterClassName="c-lore-page__mobile-filter"
        filterTriggerClassName="c-lore-page__mobile-filter-trigger"
        statusClassName="c-lore-page__mobile-status"
        sheetTitle="设定目录"
        sheetDescription={`当前显示 ${resultCount} / ${totalCount} 条设定`}
        sheetClassName="c-lore-directory-sheet"
        sheetBodyClassName="c-lore-directory-sheet__body"
        sheetFooterClassName="c-lore-directory-sheet__footer"
        footer={(
          <>
            <Button
              type="button"
              variant="ghost"
              onClick={() => onQueryChange('')}
              disabled={!normalizedQuery}
            >
              清除搜索
            </Button>
            <SheetClose asChild>
              <Button type="button">完成</Button>
            </SheetClose>
          </>
        )}
      >
        <LoreDirectoryList
          version={version}
          groups={filteredGroups}
          currentCategory={currentRoute.category}
          currentEntryId={currentRoute.entryId}
          isSearching={Boolean(normalizedQuery)}
          searchQuery={query}
        />
      </CatalogMobileToolbar>
    </CatalogStickyPanel>
  );
}

function LoreDirectoryList({
  version,
  groups,
  currentCategory,
  currentEntryId,
  isSearching,
  searchQuery = '',
}: {
  version: VersionKey;
  groups: LoreCategoryGroup[];
  currentCategory?: LoreCategory;
  currentEntryId?: number;
  isSearching: boolean;
  searchQuery?: string;
}) {
  return (
    <nav className="c-lore-directory__nav" aria-label="设定目录">
      <IntentPrefetchLink
        href={withLoreSearchQuery(loreIndexPath(version), searchQuery) as import('next').Route}
        className="c-lore-directory__home-link"
        aria-current={!currentCategory ? 'page' : undefined}
      >
        设定集总览
      </IntentPrefetchLink>
      <div className="c-lore-directory__groups">
        {groups.length > 0 ? groups.map((group) => {
          const isCurrentCategory = group.category === currentCategory;
          return (
            <section key={group.category} className="c-lore-directory__group">
              <IntentPrefetchLink
                href={withLoreSearchQuery(loreCategoryPath(version, group.category), searchQuery) as import('next').Route}
                className="c-lore-directory__category-link"
                aria-current={isCurrentCategory && !currentEntryId ? 'page' : undefined}
              >
                <span>{group.category}</span>
                <span className="c-lore-directory__count">{group.count}</span>
              </IntentPrefetchLink>
              <details className="c-lore-directory__entries" open={isSearching || isCurrentCategory}>
                <summary>词条</summary>
                <ol>
                  {group.entries.map((entry) => (
                    <li key={entry.id}>
                      <a
                        href={withLoreSearchQuery(loreEntryPath(version, entry), searchQuery)}
                        className="c-lore-directory__entry-link"
                        aria-current={entry.id === currentEntryId ? 'page' : undefined}
                      >
                        {entry.title}
                      </a>
                    </li>
                  ))}
                </ol>
              </details>
            </section>
          );
        }) : (
          <p className="c-lore-directory__empty" role="status">没有匹配的设定</p>
        )}
      </div>
    </nav>
  );
}

function filterLoreDirectoryGroups(
  groups: readonly LoreCategoryGroup[],
  normalizedQuery: string,
): LoreCategoryGroup[] {
  return filterLoreGroups(groups, normalizedQuery);
}

function currentLoreRoute(pathname: string): { category?: LoreCategory; entryId?: number } {
  const segments = pathname.split('/').filter(Boolean);
  if (segments[1] !== 'lore') return {};

  const rawCategory = segments[2];
  const category = rawCategory ? decodeLoreRouteSegment(rawCategory) as LoreCategory : undefined;
  const rawEntry = segments[3];
  const entry = rawEntry ? parseLoreEntrySlug(rawEntry) : null;

  return {
    category,
    entryId: entry?.id,
  };
}
