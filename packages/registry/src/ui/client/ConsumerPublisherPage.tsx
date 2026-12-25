'use client';

import { useTranslations } from '@daoyuan/i18n/react';
import { registryMessages } from '@daoyuan/registry/messages';

import { useCallback, useMemo } from 'react';
import { Star } from 'lucide-react';
import { DEFAULT_PACKAGE_LIST_PAGE_SIZE, publisherPackageListQueryCodec } from '@daoyuan/registry/domain/contracts';
import { workshopDirectoryPath } from '@daoyuan/registry/domain/presentation';
import { PublisherProfile } from '@daoyuan/registry/ui/PublisherProfile';
import type {
  ConsumerDirectoryPackageActionProps,
} from '@daoyuan/registry/action-slots';
import { ConsumerBackLink } from './ConsumerBackLink';
import { useConsumerRegistryActions } from './ConsumerRegistryActionsContext';
import { ConsumerMissingContent } from './ConsumerMissingContent';
import { ConsumerPackageDirectory } from './directory/ConsumerPackageDirectory';
import { ConsumerDirectoryLayout, ConsumerDirectoryLayoutFallback } from './directory/ConsumerDirectoryLayout';
import {
  DirectoryScopeFilters,
  directoryScopeEmptyState,
  useDirectoryScope,
} from './directory/DirectoryScopeFilters';
import { PackageFavoriteButton } from './favorites/PackageFavoriteButton';
import { useDirectorySearchMode } from './directory/use-directory-search-mode';
import { DirectoryMobileChrome } from './directory/DirectoryMobileChrome';
import { PublisherAvatar } from './PublisherAvatar';
import { usePinnedPublisherProjection } from './use-pinned-consumer-projection';
import { useDirectoryQueryState, useDirectorySortState } from './directory/use-directory-query-state';
import { useDirectoryCollection } from './directory/use-directory-collection';
import { useDirectoryEntrySearch } from './directory/use-directory-entry-search';
import { DirectoryEntrySearchStatus } from './directory/DirectoryEntrySearchStatus';
import { DirectoryLoadFailure } from './directory/DirectoryLoadFailure';
import { DirectoryFilterChips, hasDirectoryFilters, useDirectoryEmptyAction } from './directory/DirectoryFilterChips';

type ConsumerPublisherPageProps = Readonly<{
  initialProjection: unknown | null;
  publisherId: string;
}>;

export function ConsumerPublisherPage({ initialProjection, publisherId }: ConsumerPublisherPageProps) {
  const t = useTranslations(registryMessages);
  const {
    slots: { DirectoryPackageAction, DirectoryPackageStatus, RegistryStatus },
    installedPackageIds,
    isPackageUpdatable,
  } = useConsumerRegistryActions();
  const { query, setQuery, setTag, setType } = useDirectoryQueryState();
  const { sort, setSort } = useDirectorySortState();
  const registryQuery = useMemo(() => ({
    kind: 'publisher' as const, publisherId,
    query: publisherPackageListQueryCodec.encode({ cursor: null, limit: DEFAULT_PACKAGE_LIST_PAGE_SIZE, query: null }),
  }), [publisherId]);
  const pinned = usePinnedPublisherProjection({
    initialProjection,
    query: registryQuery,
    routeKey: `publisher:${publisherId}?${JSON.stringify(registryQuery.query.data)}`,
  });
  const page = pinned.projection;
  const collection = useDirectoryCollection(page?.packages ?? null, useMemo(() => ({ publisherId }), [publisherId]));
  const items = useMemo(() => collection.items.filter((item) => (
    (query.type === 'all' || item.type === query.type)
    && (query.tag === null || item.latestRelease.tags.includes(query.tag))
  )), [collection.items, query.tag, query.type]);
  const { searchMode } = useDirectorySearchMode();
  const entrySearch = useDirectoryEntrySearch(items, query.query, searchMode === 'detailed');
  const { scope, installedScope, onScopeChange, onInstalledScopeChange, visibleItems, updatableCount, favoritesStatus } = useDirectoryScope(
    entrySearch.items,
    installedPackageIds,
    isPackageUpdatable,
  );
  // Memoized cards use stable render slots so page renders do not rerender the whole grid.
  const renderDirectoryAction = useCallback((item: ConsumerDirectoryPackageActionProps['item']) => (
    <DirectoryPackageAction
      item={item}
      interactive={pinned.interactive}
      favorite={<PackageFavoriteButton packageId={item.packageId} displayName={item.latestRelease.displayName} />}
    />
  ), [DirectoryPackageAction, pinned.interactive]);
  const renderDirectoryStatus = useCallback((item: ConsumerDirectoryPackageActionProps['item']) => (
    <DirectoryPackageStatus item={item} interactive={pinned.interactive} />
  ), [DirectoryPackageStatus, pinned.interactive]);
  const filtersActive = hasDirectoryFilters(query);
  const scopeEmpty = directoryScopeEmptyState(scope, installedScope, t, filtersActive, favoritesStatus);
  const hasActiveFilters = filtersActive || scope !== 'all';
  // The sidebar no longer carries a reset; chips and the empty state offer it, as on the public directory.
  const filterControls = { query, setQuery, setType, setTag };
  const emptyAction = useDirectoryEmptyAction({
    filters: filterControls, scope, installedScope, onScopeChange, onInstalledScopeChange,
  });

  return <ConsumerDirectoryLayout query={query} setTag={setTag} setType={setType}
    source={pinned.source}
    navigation={<ConsumerBackLink fallbackHref={workshopDirectoryPath({ query: null, type: 'all', tag: null })}>{t("back_to_directory")}</ConsumerBackLink>}
    mobileChrome={<DirectoryMobileChrome title={page?.publisher.currentDisplayName ?? t("publisher_s_packages")}
      scope={scope}
      installedScope={installedScope}
      onScopeChange={onScopeChange}
      onInstalledScopeChange={onInstalledScopeChange}
    />}
    banner={page ? <PublisherProfile publisher={page.publisher}
      avatar={<PublisherAvatar avatarUrl={page.publisher.currentAvatarUrl} displayName={page.publisher.currentDisplayName} />} />
      : <div className="c-directory__banner c-app-entrance__lead"><h1>{t("publisher_s_packages")}</h1></div>}>
    {page === null ? <ConsumerMissingContent checking={pinned.status === 'loading'} failureReason={pinned.failureReason}
      failure={pinned.failure} onRetry={pinned.retry} unavailable={pinned.unavailable} /> : <>
      <RegistryStatus failureReason={pinned.failureReason} failure={pinned.failure}
        interactive={pinned.interactive} onRetry={pinned.retry} status={pinned.status} />
      <ConsumerPackageDirectory status={<DirectoryEntrySearchStatus search={entrySearch} />} items={visibleItems} sort={sort}
        onSortChange={setSort}
        emptyPending={collection.loading || collection.failure !== null || collection.unavailable || entrySearch.loading || entrySearch.remaining > 0 || entrySearch.failed > 0}
        collectionLoading={collection.loading}
        collectionFailed={collection.failure !== null || collection.unavailable}
        onRetryCollection={collection.failure ? collection.retry : undefined}
        headingActions={<DirectoryScopeFilters
          scope={scope}
          installedScope={installedScope}
          onScopeChange={onScopeChange}
          onInstalledScopeChange={onInstalledScopeChange}
          updatableCount={updatableCount}
        />}
        filters={<DirectoryFilterChips {...filterControls} />}
        title={t("public_packages")} titleId="publisher-packages-title" hasActiveFilters={hasActiveFilters && scope === 'all'}
        emptyTitle={scopeEmpty?.title ?? t("this_publisher_has_no_public_packages_yet")}
        emptyDescription={scopeEmpty?.description ?? t("approved_and_published_versions_will_appear_here")}
        emptyIcon={scope === 'favorited' ? Star : undefined}
        emptyAction={emptyAction}
        loadStatus={collection.loading ? <p role="status" className="c-directory-load-status">{t("loading_more_packages")}</p>
          : collection.failure ? <DirectoryLoadFailure failure={collection.failure} message={t("remaining_packages_temporarily_unavailable")}
            onRetry={collection.retry} retryLabel={t("retry_loading")} />
          : null}
        showPublisher={false}
        renderAction={renderDirectoryAction}
        renderStatus={renderDirectoryStatus} />
    </>}
  </ConsumerDirectoryLayout>;
}

/** Prerendered publisher shell shown until the URL-driven page renders on the client. */
export function ConsumerPublisherPageFallback() {
  const t = useTranslations(registryMessages);
  return <ConsumerDirectoryLayoutFallback
    navigation={<ConsumerBackLink fallbackHref={workshopDirectoryPath({ query: null, type: 'all', tag: null })}>{t("back_to_directory")}</ConsumerBackLink>}
    banner={<div className="c-directory__banner c-app-entrance__lead"><h1>{t("publisher_s_packages")}</h1></div>} />;
}
