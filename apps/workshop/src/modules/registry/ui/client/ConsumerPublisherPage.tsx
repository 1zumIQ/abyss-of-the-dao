'use client';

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
import { ConsumerPackageDirectory } from './ConsumerPackageDirectory';
import { ConsumerDirectoryLayout } from './ConsumerDirectoryLayout';
import {
  DirectoryScopeFilters,
  directoryScopeEmptyState,
  useDirectoryScope,
  type IsPackageUpdatable,
} from './DirectoryScopeFilters';
import { useDirectorySearchMode } from '@/modules/shell/ui/use-directory-search-mode';
import { DirectoryMobileChrome } from './DirectoryMobileChrome';
import { PublisherAvatar } from './PublisherAvatar';
import { usePinnedPublisherProjection } from './use-pinned-consumer-projection';
import { useDirectoryQueryState, useDirectorySortState } from './use-directory-query-state';
import { useDirectoryCollection } from './use-directory-collection';
import { useDirectoryEntrySearch } from './use-directory-entry-search';
import { DirectoryEntrySearchStatus } from './DirectoryEntrySearchStatus';

type ConsumerPublisherPageProps = Readonly<{
  actionSlots: ConsumerRegistryActionSlots;
  initialProjection: unknown | null;
  publisherId: string;
  installedPackageIds?: ReadonlySet<string>;
  isPackageUpdatable?: IsPackageUpdatable;
}>;

export function ConsumerPublisherPage({ actionSlots, initialProjection, publisherId, installedPackageIds, isPackageUpdatable }: ConsumerPublisherPageProps) {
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
  // 卡片是 memo 的:渲染槽保持稳定引用,页面渲染不会连带重渲染整个网格。
  const renderDirectoryAction = useCallback((item: ConsumerDirectoryPackageActionProps['item']) => (
    <DirectoryPackageAction item={item} interactive={pinned.interactive} />
  ), [DirectoryPackageAction, pinned.interactive]);
  const renderDirectoryStatus = useCallback((item: ConsumerDirectoryPackageActionProps['item']) => (
    <DirectoryPackageStatus item={item} interactive={pinned.interactive} />
  ), [DirectoryPackageStatus, pinned.interactive]);
  const scopeEmpty = directoryScopeEmptyState(scope, installedScope);
  const hasActiveFilters = query.query !== null || query.type !== 'all' || query.tag !== null || scope !== 'all';

  return <ConsumerDirectoryLayout query={query} setQuery={setQuery} setTag={setTag} setType={setType}
    title="作者作品" source={pinned.source}
    navigation={<ConsumerBackLink fallbackHref={workshopDirectoryPath({ query: null, type: 'all', tag: null })}>返回目录</ConsumerBackLink>}
    mobileChrome={<DirectoryMobileChrome title={page?.publisher.currentDisplayName ?? '作者作品'}
      scope={scope}
      installedScope={installedScope}
      onScopeChange={onScopeChange}
      onInstalledScopeChange={onInstalledScopeChange}
    />}
    banner={page ? <PublisherProfile publisher={page.publisher}
      avatar={<PublisherAvatar avatarUrl={page.publisher.currentAvatarUrl} displayName={page.publisher.currentDisplayName} />} />
      : <div className="c-directory__banner"><h1>作者作品</h1></div>}>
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
        title="公开作品" titleId="publisher-packages-title" hasActiveFilters={hasActiveFilters && scope !== 'installed'}
        emptyTitle={scopeEmpty?.title ?? '该作者还没有公开发布的作品'}
        emptyDescription={scopeEmpty?.description ?? '通过审核并完成发布的版本会出现在这里。'}
        loadStatus={collection.loading ? <p role="status" className="c-directory-load-status">正在加载更多作品…</p>
          : collection.failed ? <div role="alert">其余作品暂不可用。<button type="button" className="c-button c-button--outline" onClick={collection.retry}>重试加载</button></div>
          : null}
        showPublisher={false}
        renderAction={renderDirectoryAction}
        renderStatus={renderDirectoryStatus} />
    </>}
  </ConsumerDirectoryLayout>;
}
