'use client';

import { useTranslations } from '@daoyuan/i18n/react';
import { Button } from '@daoyuan/ui/button';
import { registryMessages } from '@daoyuan/registry/messages';

import { useCallback, useMemo } from 'react';

import { packageListQueryCodec } from '@daoyuan/registry/domain/contracts';
import { workshopDirectoryPath } from '@daoyuan/registry/domain/presentation';
import type {
  ConsumerDirectoryPackageActionProps,
} from '@daoyuan/registry/action-slots';
import { Boxes } from 'lucide-react';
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

function DirectoryBanner() {
  const t = useTranslations(registryMessages);
  return <div className="c-directory__banner c-app-entrance__lead"><Boxes aria-hidden="true" />
    <div><h1>{t("public_directory")}</h1><p>{t("browse_official_dlc_and_community_mod_then_select_content_to_check_com")}</p></div>
  </div>;
}

/** Prerendered directory shell shown until the URL-driven page renders on the client. */
export function ConsumerDirectoryPageFallback() {
  return <ConsumerDirectoryLayoutFallback banner={<DirectoryBanner />} />;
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
    query: packageListQueryCodec.encode({ cursor: null, type, tag, query: null, limit: 60 }),
  }), [tag, type]);
  const routeKey = workshopDirectoryPath({ query: null, type, tag });
  const pinned = usePinnedDirectoryProjection({
    initialProjection: type === 'all' && tag === null ? initialProjection : null,
    query: registryQuery,
    routeKey,
  });
  const result = pinned.projection;
  const collection = useDirectoryCollection(result, registryQuery);
  const { searchMode } = useDirectorySearchMode();
  const entrySearch = useDirectoryEntrySearch(collection.items, query.query, searchMode === 'detailed');
  const { scope, installedScope, onScopeChange, onInstalledScopeChange, visibleItems } = useDirectoryScope(
    entrySearch.items,
    installedPackageIds,
    isPackageUpdatable,
  );
  const scopeEmpty = directoryScopeEmptyState(scope, installedScope, t);
  const hasActiveFilters = query.query !== null || query.type !== 'all' || query.tag !== null || scope !== 'all';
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
    <ConsumerDirectoryLayout query={query} setQuery={setQuery} setTag={setTag} setType={setType}
      source={pinned.source} mobileChrome={<DirectoryMobileChrome
        scope={scope}
        installedScope={installedScope}
        onScopeChange={onScopeChange}
        onInstalledScopeChange={onInstalledScopeChange}
      />}
      banner={<DirectoryBanner />}>
      {result !== null ? <RegistryStatus
        failureCategory={pinned.failureCategory}
        failureId={pinned.failureId}
        interactive={pinned.interactive}
        onRetry={pinned.retry}
        status={pinned.status}
      /> : null}
      {result === null ? (
        <div className="c-directory__loading">
          <ConsumerMissingContent checking={pinned.status === 'loading'}
            failureReason={pinned.failureReason} failureId={pinned.failureId}
            onRetry={pinned.retry} unavailable={pinned.unavailable} />
        </div>
      ) : (
      <ConsumerPackageDirectory
        status={<DirectoryEntrySearchStatus search={entrySearch} />}
        items={visibleItems}
        sort={sort}
        onSortChange={setSort}
        emptyPending={collection.loading || collection.failed || collection.unavailable || entrySearch.loading || entrySearch.remaining > 0 || entrySearch.failed > 0}
        collectionLoading={collection.loading}
        collectionFailed={collection.failed || collection.unavailable}
        headingActions={<DirectoryScopeFilters
          scope={scope}
          installedScope={installedScope}
          onScopeChange={onScopeChange}
          onInstalledScopeChange={onInstalledScopeChange}
        />}
        title={hasActiveFilters ? t("filtered_results") : t("directory_content")}
        titleId="workshop-directory-title"
        hasActiveFilters={hasActiveFilters && scope === 'all'}
        emptyTitle={scopeEmpty?.title}
        emptyDescription={scopeEmpty?.description}
        loadStatus={collection.loading ? <p role="status" className="c-directory-load-status">{t("loading_more_content")}</p>
          : collection.failed ? <div role="alert">{t("remaining_content_temporarily_unavailable")}<Button type="button" variant="outline" onClick={collection.retry}>{t("retry_loading")}</Button></div>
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
