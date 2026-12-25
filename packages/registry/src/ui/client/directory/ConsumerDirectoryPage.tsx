'use client';

import { useTranslations } from '@daoyuan/i18n/react';
import { ChangingCount } from '@daoyuan/ui/changing-count';
import { registryMessages } from '@daoyuan/registry/messages';

import { useCallback, useMemo } from 'react';

import { DEFAULT_PACKAGE_LIST_PAGE_SIZE, packageListQueryCodec } from '@daoyuan/registry/domain/contracts';
import { workshopDirectoryPath } from '@daoyuan/registry/domain/presentation';
import type {
  ConsumerDirectoryPackageActionProps,
} from '@daoyuan/registry/action-slots';
import { Boxes, Star } from 'lucide-react';
import { ConsumerDirectoryLayout, ConsumerDirectoryLayoutFallback } from './ConsumerDirectoryLayout';
import {
  DirectoryScopeFilters,
  directoryScopeEmptyState,
  useDirectoryScope,
} from './DirectoryScopeFilters';
import { PackageFavoriteButton } from '../favorites/PackageFavoriteButton';
import { useDirectorySearchMode } from './use-directory-search-mode';

import { ConsumerMissingContent } from '../ConsumerMissingContent';
import { useConsumerRegistryActions } from '../ConsumerRegistryActionsContext';
import { ConsumerPackageDirectory } from './ConsumerPackageDirectory';
import { DirectoryMobileChrome } from './DirectoryMobileChrome';
import { useDirectoryQueryState, useDirectorySortState } from './use-directory-query-state';
import { usePinnedDirectoryProjection } from '../use-pinned-consumer-projection';
import { useDirectoryCollection } from './use-directory-collection';
import { useDirectoryEntrySearch } from './use-directory-entry-search';
import { DirectoryEntrySearchStatus } from './DirectoryEntrySearchStatus';
import { DirectoryLoadFailure } from './DirectoryLoadFailure';
import { DirectoryFilterChips, hasDirectoryFilters, useDirectoryEmptyAction } from './DirectoryFilterChips';

/**
 * Mark, page heading and a one-line summary. It leads the list head row once the list controls render, and stands
 * alone in the banner slot while the registry is still loading or unavailable; without a count only the lead shows.
 */
function DirectoryTitle({ lead, count }: Readonly<{ lead: string; count?: number }>) {
  const t = useTranslations(registryMessages);
  return <div className="c-directory-title">
    <span className="c-directory-title__mark" aria-hidden="true"><Boxes /></span>
    <div className="c-directory-title__copy">
      <h1>{t("public_directory")}</h1>
      <p className="c-directory-title__meta">
        {lead}
        {count === undefined ? null : <> · <b><ChangingCount count={count}>{count}</ChangingCount></b> {t(count === 1 ? "work_count_one" : "work_count_other")}</>}
      </p>
    </div>
  </div>;
}

function DirectoryHead({ lead }: Readonly<{ lead: string }>) {
  return <div className="c-directory-head c-app-entrance__lead"><DirectoryTitle lead={lead} /></div>;
}

function DirectoryFallbackHead() {
  const t = useTranslations(registryMessages);
  return <DirectoryHead lead={t("official_dlc_and_community_mod")} />;
}

/** Prerendered directory shell shown until the URL-driven page renders on the client. */
export function ConsumerDirectoryPageFallback() {
  return <ConsumerDirectoryLayoutFallback banner={<DirectoryFallbackHead />} />;
}

export function ConsumerDirectoryPage({
  initialProjection,
}: Readonly<{
  initialProjection: unknown;
}>) {
  const t = useTranslations(registryMessages);
  const {
    slots: { DirectoryPackageAction, DirectoryPackageStatus, RegistryStatus },
    installedPackageIds,
    isPackageUpdatable,
  } = useConsumerRegistryActions();
  const {
    query,
    setQuery,
    setTag,
    setType,
  } = useDirectoryQueryState();
  const { sort, setSort } = useDirectorySortState();
  const { type, tag } = query;
  const registryQuery = useMemo(() => ({
    kind: 'directory' as const,
    query: packageListQueryCodec.encode({ cursor: null, type, tag, query: null, limit: DEFAULT_PACKAGE_LIST_PAGE_SIZE }),
  }), [tag, type]);
  const routeKey = workshopDirectoryPath({ query: null, type, tag });
  const pinned = usePinnedDirectoryProjection({
    initialProjection: type === 'all' && tag === null ? initialProjection : null,
    query: registryQuery,
    routeKey,
  });
  const result = pinned.projection;
  const collection = useDirectoryCollection(result, useMemo(() => ({ type, tag }), [tag, type]));
  const { searchMode } = useDirectorySearchMode();
  const entrySearch = useDirectoryEntrySearch(collection.items, query.query, searchMode === 'detailed');
  const { scope, installedScope, onScopeChange, onInstalledScopeChange, visibleItems, updatableCount, favoritesStatus } = useDirectoryScope(
    entrySearch.items,
    installedPackageIds,
    isPackageUpdatable,
  );
  const filtersActive = hasDirectoryFilters(query);
  const scopeEmpty = directoryScopeEmptyState(scope, installedScope, t, filtersActive, favoritesStatus);
  const hasActiveFilters = filtersActive || scope !== 'all';
  const filterControls = { query, setQuery, setType, setTag };
  const metaLead = scope === 'favorited' ? t("favorited")
    : scope === 'installed' ? t(installedScope === 'updatable' ? "update_available" : "installed")
      : filtersActive ? t("filtered_results") : t("official_dlc_and_community_mod");
  const emptyAction = useDirectoryEmptyAction({
    filters: filterControls, scope, installedScope, onScopeChange, onInstalledScopeChange,
  });
  // Memoized cards require stable render slots; otherwise collection reads,
  // count arrival, and search-state changes rerender the entire grid.
  const renderDirectoryAction = useCallback((item: ConsumerDirectoryPackageActionProps['item']) => (
    <DirectoryPackageAction
      item={item}
      interactive={pinned.interactive}
      favorite={<PackageFavoriteButton packageId={item.packageId} displayName={item.latestRelease.displayName} />}
    />
  ), [DirectoryPackageAction, pinned.interactive]);
  const renderDirectoryStatus = useCallback((item: ConsumerDirectoryPackageActionProps['item']) => (
    <DirectoryPackageStatus
      item={item}
      interactive={pinned.interactive}
    />
  ), [DirectoryPackageStatus, pinned.interactive]);

  return (
    <ConsumerDirectoryLayout query={query} setTag={setTag} setType={setType}
      source={pinned.source} mobileChrome={<DirectoryMobileChrome
        scope={scope}
        installedScope={installedScope}
        onScopeChange={onScopeChange}
        onInstalledScopeChange={onInstalledScopeChange}
      />}
      banner={result === null ? <DirectoryHead lead={metaLead} /> : null}>
      {result !== null ? <RegistryStatus
        failureReason={pinned.failureReason}
        failure={pinned.failure}
        interactive={pinned.interactive}
        onRetry={pinned.retry}
        status={pinned.status}
      /> : null}
      {result === null ? (
        <div className="c-directory__loading">
          <ConsumerMissingContent checking={pinned.status === 'loading'}
            failureReason={pinned.failureReason} failure={pinned.failure}
            onRetry={pinned.retry} unavailable={pinned.unavailable} />
        </div>
      ) : (
      <ConsumerPackageDirectory
        status={<DirectoryEntrySearchStatus search={entrySearch} />}
        items={visibleItems}
        sort={sort}
        onSortChange={setSort}
        emptyPending={collection.loading || collection.failure !== null || collection.unavailable || entrySearch.loading || entrySearch.remaining > 0 || entrySearch.failed > 0}
        collectionLoading={collection.loading}
        collectionFailed={collection.failure !== null || collection.unavailable}
        onRetryCollection={collection.failure ? collection.retry : undefined}
        lead={<DirectoryTitle lead={metaLead} count={visibleItems.length} />}
        filters={<DirectoryFilterChips {...filterControls} />}
        headingActions={<DirectoryScopeFilters
          scope={scope}
          installedScope={installedScope}
          onScopeChange={onScopeChange}
          onInstalledScopeChange={onInstalledScopeChange}
          updatableCount={updatableCount}
        />}
        title={hasActiveFilters ? t("filtered_results") : t("directory_content")}
        titleId="workshop-directory-title"
        hasActiveFilters={hasActiveFilters && scope === 'all'}
        emptyTitle={scopeEmpty?.title}
        emptyDescription={scopeEmpty?.description}
        emptyIcon={scope === 'favorited' ? Star : undefined}
        emptyAction={emptyAction}
        loadStatus={collection.loading ? <p role="status" className="c-directory-load-status">{t("loading_more_content")}</p>
          : collection.failure ? <DirectoryLoadFailure failure={collection.failure} message={t("remaining_content_temporarily_unavailable")}
            onRetry={collection.retry} retryLabel={t("retry_loading")} />
          : null}
        renderAction={renderDirectoryAction}
        renderStatus={renderDirectoryStatus}
      />
      )}
      <span aria-atomic="true" aria-live="polite" className="sr-only">
        {t("value_directory_results_loaded", { value1: collection.items.length })}
      </span>
    </ConsumerDirectoryLayout>
  );
}
