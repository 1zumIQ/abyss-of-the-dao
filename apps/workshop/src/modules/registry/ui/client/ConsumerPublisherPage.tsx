'use client';

import { useTranslations } from '@daoyuan/i18n/react';
import { registryMessages } from '@/modules/registry/ui/messages';

import { useCallback, useMemo } from 'react';
import { publisherPackageListQueryCodec } from '@/modules/registry/domain/contracts';
import { workshopDirectoryPath } from '@/modules/registry/domain/presentation';
import { PublisherProfile } from '@/modules/registry/ui/PublisherProfile';
import type {
  ConsumerDirectoryPackageActionProps,
  ConsumerRegistryActionSlots,
} from '@/modules/registry/ui/ConsumerRegistryActionSlots';
import { ConsumerBackLink } from './ConsumerBackLink';
import { ConsumerMissingContent } from './ConsumerMissingContent';
import { ConsumerPackageDirectory } from './directory/ConsumerPackageDirectory';
import { ConsumerDirectoryLayout, ConsumerDirectoryLayoutFallback } from './directory/ConsumerDirectoryLayout';
import {
  DirectoryScopeFilters,
  directoryScopeEmptyState,
  useDirectoryScope,
  type IsPackageUpdatable,
} from './directory/DirectoryScopeFilters';
import { useDirectorySearchMode } from '@/modules/shell/ui/use-directory-search-mode';
import { DirectoryMobileChrome } from './directory/DirectoryMobileChrome';
import { PublisherAvatar } from './PublisherAvatar';
import { usePinnedPublisherProjection } from './use-pinned-consumer-projection';
import { useDirectoryQueryState, useDirectorySortState } from './directory/use-directory-query-state';
import { useDirectoryCollection } from './directory/use-directory-collection';
import { useDirectoryEntrySearch } from './directory/use-directory-entry-search';
import { DirectoryEntrySearchStatus } from './directory/DirectoryEntrySearchStatus';

type ConsumerPublisherPageProps = Readonly<{
  actionSlots: ConsumerRegistryActionSlots;
  initialProjection: unknown | null;
  publisherId: string;
  installedPackageIds?: ReadonlySet<string>;
  isPackageUpdatable?: IsPackageUpdatable;
}>;

export function ConsumerPublisherPage({ actionSlots, initialProjection, publisherId, installedPackageIds, isPackageUpdatable }: ConsumerPublisherPageProps) {
  const t = useTranslations(registryMessages);
  const { DirectoryPackageAction, DirectoryPackageStatus, RegistryStatus } = actionSlots;
  const { query, setQuery, setTag, setType } = useDirectoryQueryState();
  const { sort, setSort } = useDirectorySortState();
  const registryQuery = useMemo(() => ({
    kind: 'publisher' as const, publisherId,
    query: publisherPackageListQueryCodec.encode({ cursor: null, limit: 60, query: null }),
  }), [publisherId]);
  const pinned = usePinnedPublisherProjection({
    initialProjection,
    query: registryQuery,
    routeKey: `publisher:${publisherId}?${JSON.stringify(registryQuery.query.data)}`,
  });
  const page = pinned.projection;
  const collection = useDirectoryCollection(page?.packages ?? null, registryQuery);
  const items = useMemo(() => collection.items.filter((item) => (
    (query.type === 'all' || item.type === query.type)
    && (query.tag === null || item.latestRelease.tags.includes(query.tag))
  )), [collection.items, query.tag, query.type]);
  const { searchMode } = useDirectorySearchMode();
  const entrySearch = useDirectoryEntrySearch(items, query.query, searchMode === 'detailed');
  const { scope, installedScope, onScopeChange, onInstalledScopeChange, visibleItems } = useDirectoryScope(
    entrySearch.items,
    installedPackageIds,
    isPackageUpdatable,
  );
  // Memoized cards use stable render slots so page renders do not rerender the whole grid.
  const renderDirectoryAction = useCallback((item: ConsumerDirectoryPackageActionProps['item']) => (
    <DirectoryPackageAction item={item} interactive={pinned.interactive} />
  ), [DirectoryPackageAction, pinned.interactive]);
  const renderDirectoryStatus = useCallback((item: ConsumerDirectoryPackageActionProps['item']) => (
    <DirectoryPackageStatus item={item} interactive={pinned.interactive} />
  ), [DirectoryPackageStatus, pinned.interactive]);
  const scopeEmpty = directoryScopeEmptyState(scope, installedScope, t);
  const hasActiveFilters = query.query !== null || query.type !== 'all' || query.tag !== null || scope !== 'all';

  return <ConsumerDirectoryLayout query={query} setQuery={setQuery} setTag={setTag} setType={setType}
    title={t("publisher_s_packages")} source={pinned.source}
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
      failureId={pinned.failureId} onRetry={pinned.retry} unavailable={pinned.unavailable} /> : <>
      <RegistryStatus failureCategory={pinned.failureCategory} failureId={pinned.failureId}
        interactive={pinned.interactive} onRetry={pinned.retry} status={pinned.status} />
      <ConsumerPackageDirectory status={<DirectoryEntrySearchStatus search={entrySearch} />} items={visibleItems} layout="gallery" sort={sort}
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
        title={t("public_packages")} titleId="publisher-packages-title" hasActiveFilters={hasActiveFilters && scope !== 'installed'}
        emptyTitle={scopeEmpty?.title ?? t("this_publisher_has_no_public_packages_yet")}
        emptyDescription={scopeEmpty?.description ?? t("approved_and_published_versions_will_appear_here")}
        loadStatus={collection.loading ? <p role="status" className="c-directory-load-status">{t("loading_more_packages")}</p>
          : collection.failed ? <div role="alert">{t("remaining_packages_temporarily_unavailable")}<button type="button" className="c-button c-button--outline" onClick={collection.retry}>{t("retry_loading")}</button></div>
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
  return <ConsumerDirectoryLayoutFallback title={t("publisher_s_packages")}
    navigation={<ConsumerBackLink fallbackHref={workshopDirectoryPath({ query: null, type: 'all', tag: null })}>{t("back_to_directory")}</ConsumerBackLink>}
    banner={<div className="c-directory__banner c-app-entrance__lead"><h1>{t("publisher_s_packages")}</h1></div>} />;
}
