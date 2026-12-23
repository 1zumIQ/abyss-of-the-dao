'use client';

import { messages } from "./messages";
import { useTranslations } from '@daoyuan/i18n/react';

import { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { withCatalogSearchQuery } from '@/shared/search/search-query';
import {
  MobileShellChrome,
  MobileShellFilterMenuActions,
  type MobileShellMenuItem,
} from '@daoyuan/ui/mobile-shell';
import { DocumentLink } from '@daoyuan/ui/document-link';
import { DrawerClose } from '@daoyuan/ui/drawer';
import { FilterSheet } from '@daoyuan/ui/filter-sheet';
import { Button } from '@daoyuan/ui/button';
import { LoreDirectoryBrowser } from './LoreDirectoryBrowser';
import { CatalogSearchField } from '@/shared/search/CatalogSearchControls';
import { IntentPrefetchLink } from '@daoyuan/ui/intent-prefetch-link';
import {
  loreCategoryHref,
  loreEntryHref,
  loreIndexHref,
  useLoreSearchAvailable,
  useLoreSourceLabel,
  useOpenWorkshopLoreHref,
  type LoreListEntry,
  type LoreListGroup,
  type LoreLocation,
  type LoreSource,
  type WorkshopLoreSource,
} from './lore-source';
import { LoreDirectoryNotice } from './LoreDirectoryNotice';
import type { WorkshopLoreDirectoryNotice } from './useWorkshopLoreDirectory';

/** The catalog shell owns the query and provider-ranked results for both layouts. */
type LoreDirectoryProps = {
  source: LoreSource;
  currentRoute: LoreLocation;
  query: string;
  onQueryChange: (value: string) => void;
  onSearchIntent?: () => void;
  normalizedQuery: string;
  filteredGroups: readonly LoreListGroup[];
  resultCount: number;
  totalCount: number;
  searchStatusLabel?: string;
  directoryNotice?: WorkshopLoreDirectoryNotice | null;
};

type LoreMobileControlsProps = Pick<LoreDirectoryProps,
  'source' | 'currentRoute' | 'query' | 'onQueryChange' | 'onSearchIntent' | 'filteredGroups' | 'searchStatusLabel' | 'directoryNotice'
>;

export function LoreDirectory({
  source,
  currentRoute,
  query,
  onQueryChange,
  onSearchIntent,
  normalizedQuery,
  filteredGroups,
  resultCount,
  totalCount,
  searchStatusLabel,
  directoryNotice = null,
}: LoreDirectoryProps) {
  const t = useTranslations(messages);
  const sourceLabel = useLoreSourceLabel(source);
  const searchAvailable = useLoreSearchAvailable(source);
  const statusLabel = searchStatusLabel
    ?? (normalizedQuery ? t('entryResultsCount', { p0: resultCount, p1: totalCount }) : sourceLabel);

  return (
    <aside id="lore-directory" className="c-grid-sidebar c-grid-reflow-sidebar c-character-detail__portrait-panel c-lore-directory c-lore-directory--desktop c-scroll-region">
      <div className="c-lore-directory__heading">
        <span>{t('loreDirectory')}</span>
        <small>{statusLabel}</small>
      </div>
      {searchAvailable ? (
        <CatalogSearchField
          label={t('searchLore')}
          value={query}
          onValueChange={onQueryChange}
          onSearchIntent={onSearchIntent}
          placeholder={t('searchLorePlaceholder')}
          className="c-lore-directory__search"
        />
      ) : null}
      <LoreDirectoryList
        source={source}
        groups={filteredGroups}
        currentCategory={currentRoute.category}
        currentEntryId={currentRoute.entryId}
        isSearching={Boolean(normalizedQuery)}
        searchQuery={query}
        notice={directoryNotice}
      />
    </aside>
  );
}

export function LoreMobileControls({
  source,
  currentRoute,
  query,
  onQueryChange,
  onSearchIntent,
  filteredGroups,
  searchStatusLabel,
  directoryNotice = null,
}: LoreMobileControlsProps) {
  const t = useTranslations(messages);
  const router = useRouter();
  const openWorkshopLoreHref = useOpenWorkshopLoreHref();
  const searchAvailable = useLoreSearchAvailable(source);
  const packageChoice = usePackageChoiceMenuItem(source);
  const [directoryOpen, setDirectoryOpen] = useState(false);
  const returnFocusRef = useRef<(() => void) | null>(null);
  const narrowedToPackage = source.kind === 'workshop' && source.packageId !== undefined;
  const activeFilterCount = (currentRoute.category ? 1 : 0) + (narrowedToPackage ? 1 : 0);
  const canResetFilters = Boolean(query.trim() || currentRoute.category || narrowedToPackage);

  function resetFilters() {
    onQueryChange('');
    if (source.kind === 'workshop') {
      if (currentRoute.category || narrowedToPackage) openWorkshopLoreHref(loreIndexHref({ ...source, packageId: undefined }), 'replace');
    } else if (currentRoute.category) {
      router.replace(loreIndexHref(source) as import('next').Route);
    }
  }

  return (
    <>
      <MobileShellChrome
        title={currentRoute.entryTitle ?? currentRoute.category ?? t('lore')}
        search={searchAvailable ? {
          label: t('searchLore'),
          value: query,
          onValueChange: onQueryChange,
          onIntent: onSearchIntent,
          placeholder: t('searchLorePlaceholder'),
        } : undefined}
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
            ...(packageChoice ? [packageChoice] : []),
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
          <LoreDirectoryBrowser source={source} groups={filteredGroups} currentCategory={currentRoute.category} currentEntryId={currentRoute.entryId} searchQuery={query} notice={directoryNotice} />
        </div>
      </FilterSheet>
    </>
  );
}

function LoreDirectoryList({
  source,
  groups,
  currentCategory,
  currentEntryId,
  isSearching,
  searchQuery = '',
  notice,
}: {
  source: LoreSource;
  groups: readonly LoreListGroup[];
  currentCategory?: string;
  currentEntryId?: LoreListEntry['id'];
  isSearching: boolean;
  searchQuery?: string;
  notice: WorkshopLoreDirectoryNotice | null;
}) {
  const t = useTranslations(messages);
  return (
    <nav className="c-lore-directory__nav" aria-label={t('loreDirectory')}>
      {source.kind === 'workshop' && source.packages.length > 1 ? (
        <LorePackageChoice source={source} overview={!currentCategory && currentEntryId === undefined} />
      ) : null}
      <IntentPrefetchLink
        href={withCatalogSearchQuery(loreIndexHref(source), searchQuery) as import('next').Route}
        prefetchMode="full"
        className="c-lore-directory__home-link"
        aria-current={!currentCategory && currentEntryId === undefined ? 'page' : undefined}
      >
        {t('loreOverview')}</IntentPrefetchLink>
      <div className="c-lore-directory__groups">
        {groups.length > 0 ? groups.map((group) => {
          const isCurrentCategory = group.category === currentCategory;
          return (
            <section key={group.category} className="c-lore-directory__group">
              <IntentPrefetchLink
                href={withCatalogSearchQuery(loreCategoryHref(source, group.category), searchQuery) as import('next').Route}
                prefetchMode="full"
                className="c-lore-directory__category-link"
                aria-current={isCurrentCategory && currentEntryId === undefined ? 'page' : undefined}
              >
                <span>{group.category}</span>
                <span className="c-lore-directory__count">{group.count}</span>
              </IntentPrefetchLink>
              <details className="c-disclosure c-lore-directory__entries" open={isSearching || isCurrentCategory}>
                <summary>{t('entry')}</summary>
                <ol>
                  {group.entries.map((entry) => (
                    <li key={entry.id}>
                      <IntentPrefetchLink
                        href={withCatalogSearchQuery(loreEntryHref(source, entry), searchQuery) as import('next').Route}
                        prefetchMode="full"
                        className="c-lore-directory__entry-link"
                        aria-current={entry.id === currentEntryId ? 'page' : undefined}
                      >
                        {entry.title}
                      </IntentPrefetchLink>
                    </li>
                  ))}
                </ol>
              </details>
            </section>
          );
        }) : notice ? <LoreDirectoryNotice notice={notice} /> : (
          <p className="c-lore-directory__empty" role="status">{t('noMatchingLore')}</p>
        )}
      </div>
    </nav>
  );
}

/**
 * The Workshop list's package choice, as a directory section: every package,
 * or one. Choosing a package shows its overview.
 */
function LorePackageChoice({ source, overview }: { source: WorkshopLoreSource; overview: boolean }) {
  const t = useTranslations(messages);
  return (
    <section className="c-lore-directory__group" aria-label={t('package')}>
      <details className="c-disclosure c-lore-directory__entries" open={overview}>
        <summary>{t('package')}</summary>
        <ol>
          {[undefined, ...source.packages].map((choice) => (
            <li key={choice?.packageId ?? ''}>
              <DocumentLink
                href={loreIndexHref({ ...source, packageId: choice?.packageId })}
                className="c-lore-directory__entry-link"
                aria-current={choice?.packageId === source.packageId || undefined}
              >
                {choice?.title ?? t('allPackages')}
              </DocumentLink>
            </li>
          ))}
        </ol>
      </details>
    </section>
  );
}

/** The package choice of the mobile menu, for a Workshop list of more than one package. */
function usePackageChoiceMenuItem(source: LoreSource): MobileShellMenuItem | null {
  const t = useTranslations(messages);
  const openWorkshopLoreHref = useOpenWorkshopLoreHref();
  if (source.kind !== 'workshop' || source.packages.length < 2) return null;
  const current = source.packages.find(({ packageId }) => packageId === source.packageId);
  return {
    kind: 'submenu',
    key: 'package',
    label: t('package'),
    trailing: current?.title ?? t('allPackages'),
    items: [undefined, ...source.packages].map((choice) => ({
      key: choice?.packageId ?? '',
      label: choice?.title ?? t('allPackages'),
      checked: choice?.packageId === source.packageId,
      onSelect: () => openWorkshopLoreHref(loreIndexHref({ ...source, packageId: choice?.packageId }), 'push'),
    })),
  };
}
