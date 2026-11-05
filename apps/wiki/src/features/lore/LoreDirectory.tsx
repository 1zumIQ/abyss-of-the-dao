'use client';

import { publicPathname } from '@daoyuan/i18n/routing';
import { messages } from "./messages";
import { useTranslations } from '@daoyuan/i18n/react';

import { useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { VERSION_LABELS, type VersionKey } from '@daoyuan/content/versioning';
import type { LoreCategory, LoreCategoryGroup } from '@daoyuan/content/lore/domain';
import {
  decodeLorePathSegment, loreCategoryPath, loreEntryPath, loreIndexPath, parseLoreEntrySlug, withLoreSearchQuery, } from '@daoyuan/content/lore/routes';
import {
  MobileShellChrome,
  MobileShellFilterMenuActions,
} from '@daoyuan/ui/mobile-shell';
import { DrawerClose } from '@daoyuan/ui/drawer';
import { FilterSheet } from '@daoyuan/ui/filter-sheet';
import { Button } from '@daoyuan/ui/button';
import { LoreDirectoryBrowser } from './LoreDirectoryBrowser';
import { CatalogSearchField } from '@/shared/search/CatalogSearchControls';
import { IntentPrefetchLink } from '@daoyuan/ui/intent-prefetch-link';

/** The catalog shell owns the query and provider-ranked results for both layouts. */
type LoreDirectoryProps = {
  version: VersionKey;
  query: string;
  onQueryChange: (value: string) => void;
  onSearchIntent?: () => void;
  normalizedQuery: string;
  filteredGroups: LoreCategoryGroup[];
  resultCount: number;
  totalCount: number;
  searchStatusLabel?: string;
};

type LoreMobileControlsProps = Pick<LoreDirectoryProps,
  'version' | 'query' | 'onQueryChange' | 'onSearchIntent' | 'filteredGroups' | 'searchStatusLabel'
>;

export function LoreDirectory({
  version,
  query,
  onQueryChange,
  onSearchIntent,
  normalizedQuery,
  filteredGroups,
  resultCount,
  totalCount,
  searchStatusLabel,
}: LoreDirectoryProps) {
  const t = useTranslations(messages);
  const pathname = publicPathname(usePathname() ?? '');
  const currentRoute = currentLoreRoute(pathname);
  const statusLabel = searchStatusLabel
    ?? (normalizedQuery ? t('entryResultsCount', { p0: resultCount, p1: totalCount }) : VERSION_LABELS[version]);

  return (
    <aside id="lore-directory" className="c-grid-reflow-sidebar c-character-detail__portrait-panel c-lore-directory c-lore-directory--desktop c-scroll-region">
      <div className="c-lore-directory__heading">
        <span>{t('loreDirectory')}</span>
        <small>{statusLabel}</small>
      </div>
      <CatalogSearchField
        label={t('searchLore')}
        value={query}
        onValueChange={onQueryChange}
        onSearchIntent={onSearchIntent}
        placeholder={t('searchLorePlaceholder')}
        className="c-lore-directory__search"
      />
      <LoreDirectoryList
        version={version}
        groups={filteredGroups}
        currentCategory={currentRoute.category}
        currentEntryId={currentRoute.entryId}
        isSearching={Boolean(normalizedQuery)}
        searchQuery={query}
      />
    </aside>
  );
}

export function LoreMobileControls({
  version,
  query,
  onQueryChange,
  onSearchIntent,
  filteredGroups,
  searchStatusLabel,
}: LoreMobileControlsProps) {
  const t = useTranslations(messages);
  const pathname = publicPathname(usePathname() ?? '');
  const router = useRouter();
  const currentRoute = currentLoreRoute(pathname);
  const [directoryOpen, setDirectoryOpen] = useState(false);
  const returnFocusRef = useRef<(() => void) | null>(null);
  const activeFilterCount = currentRoute.category ? 1 : 0;
  const canResetFilters = Boolean(query.trim() || currentRoute.category);

  const currentEntryTitle = currentRoute.entryId === undefined
    ? undefined
    : filteredGroups
        .flatMap((group) => group.entries)
        .find((entry) => entry.id === currentRoute.entryId)?.title;

  function resetFilters() {
    onQueryChange('');
    if (currentRoute.category) {
      router.replace(loreIndexPath(version) as import('next').Route);
    }
  }

  return (
    <>
      <MobileShellChrome
        title={currentEntryTitle ?? currentRoute.category ?? t('lore')}
        search={{
          label: t('searchLore'),
          value: query,
          onValueChange: onQueryChange,
          onIntent: onSearchIntent,
          placeholder: t('searchLorePlaceholder'),
        }}
        menu={{
          label: t('loreDirectorySettings'),
          badgeCount: activeFilterCount,
          items: [
            {
              kind: 'custom',
              key: 'filter-actions',
              content: (
                <MobileShellFilterMenuActions
                  activeFilterCount={activeFilterCount}
                  ariaLabel={t('loreFilterActions')}
                  resetDisabled={!canResetFilters}
                  onOpenFilters={(returnFocus) => { returnFocusRef.current = returnFocus; setDirectoryOpen(true); }}
                  onResetFilters={resetFilters}
                />
              ),
            },
          ],
        }}
      />
      <FilterSheet
        open={directoryOpen}
        onOpenChange={setDirectoryOpen}
        title={t('loreDirectory')}
        description={searchStatusLabel}
        className="c-lore-filter-sheet"
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          returnFocusRef.current?.();
          returnFocusRef.current = null;
        }}
        footer={<>
          <Button variant="outline" disabled={!canResetFilters} onClick={resetFilters}>{t('resetFilters')}</Button>
          <DrawerClose asChild><Button>{t('done')}</Button></DrawerClose>
        </>}
      >
        <div className="c-lore-browser-frame" onClickCapture={(event) => {
          if (event.target instanceof Element && event.target.closest('a[href]')) setDirectoryOpen(false);
        }}>
          <LoreDirectoryBrowser version={version} groups={filteredGroups} currentCategory={currentRoute.category} currentEntryId={currentRoute.entryId} searchQuery={query} />
        </div>
      </FilterSheet>
    </>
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
  const t = useTranslations(messages);
  return (
    <nav className="c-lore-directory__nav" aria-label={t('loreDirectory')}>
      <IntentPrefetchLink
        href={withLoreSearchQuery(loreIndexPath(version), searchQuery) as import('next').Route}
        prefetchMode="full"
        className="c-lore-directory__home-link"
        aria-current={!currentCategory ? 'page' : undefined}
      >
        {t('loreOverview')}</IntentPrefetchLink>
      <div className="c-lore-directory__groups">
        {groups.length > 0 ? groups.map((group) => {
          const isCurrentCategory = group.category === currentCategory;
          return (
            <section key={group.category} className="c-lore-directory__group">
              <IntentPrefetchLink
                href={withLoreSearchQuery(loreCategoryPath(version, group.category), searchQuery) as import('next').Route}
                prefetchMode="full"
                className="c-lore-directory__category-link"
                aria-current={isCurrentCategory && !currentEntryId ? 'page' : undefined}
              >
                <span>{group.category}</span>
                <span className="c-lore-directory__count">{group.count}</span>
              </IntentPrefetchLink>
              <details className="c-lore-directory__entries" open={isSearching || isCurrentCategory}>
                <summary>{t('entry')}</summary>
                <ol>
                  {group.entries.map((entry) => (
                    <li key={entry.id}>
                      <Link
                        href={withLoreSearchQuery(loreEntryPath(version, entry), searchQuery) as import('next').Route}
                        prefetch={false}
                        className="c-lore-directory__entry-link"
                        aria-current={entry.id === currentEntryId ? 'page' : undefined}
                      >
                        {entry.title}
                      </Link>
                    </li>
                  ))}
                </ol>
              </details>
            </section>
          );
        }) : (
          <p className="c-lore-directory__empty" role="status">{t('noMatchingLore')}</p>
        )}
      </div>
    </nav>
  );
}

function currentLoreRoute(pathname: string): { category?: LoreCategory; entryId?: number } {
  const segments = pathname.split('/').filter(Boolean);
  if (segments[1] !== 'lore') return {};

  const rawCategory = segments[2];
  const category = rawCategory ? decodeLorePathSegment(rawCategory) as LoreCategory : undefined;
  const rawEntry = segments[3];
  const entry = rawEntry ? parseLoreEntrySlug(rawEntry) : null;

  return {
    category,
    entryId: entry?.id,
  };
}
