'use client';

import { useCallback, useMemo } from 'react';

import { packageListQueryCodec } from '@/modules/registry/domain/contracts';
import { workshopDirectoryPath } from '@/modules/registry/domain/presentation';
import type {
  ConsumerDirectoryPackageActionProps,
  ConsumerRegistryActionSlots,
} from '@/modules/registry/ui/ConsumerRegistryActionSlots';
import { Boxes } from 'lucide-react';
import { ConsumerDirectoryLayout } from './ConsumerDirectoryLayout';
import {
  DirectoryScopeFilters,
  directoryScopeEmptyState,
  useDirectoryScope,
  type IsPackageUpdatable,
} from './DirectoryScopeFilters';
import { useDirectorySearchMode } from '@/modules/shell/ui/use-directory-search-mode';

import { ConsumerMissingContent } from './ConsumerMissingContent';
import { ConsumerPackageDirectory } from './ConsumerPackageDirectory';
import { DirectoryMobileChrome } from './DirectoryMobileChrome';
import { useDirectoryQueryState, useDirectorySortState } from './use-directory-query-state';
import { usePinnedDirectoryProjection } from './use-pinned-consumer-projection';
import { useDirectoryCollection } from './use-directory-collection';
import { useDirectoryEntrySearch } from './use-directory-entry-search';
import { DirectoryEntrySearchStatus } from './DirectoryEntrySearchStatus';

export function ConsumerDirectoryPage({
  actionSlots,
  initialProjection,
  installedPackageIds,
  isPackageUpdatable,
}: Readonly<{
  actionSlots: ConsumerRegistryActionSlots;
  initialProjection: unknown;
  installedPackageIds?: ReadonlySet<string>;
  isPackageUpdatable?: IsPackageUpdatable;
}>) {
  const {
    DirectoryPackageAction,
    DirectoryPackageStatus,
    RegistryStatus,
  } = actionSlots;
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
  const scopeEmpty = directoryScopeEmptyState(scope, installedScope);
  const hasActiveFilters = query.query !== null || query.type !== 'all' || query.tag !== null || scope !== 'all';
  // 卡片是 memo 的:这两个渲染槽必须是稳定引用,否则任何一次页面渲染(集合续读、
  // 计数到达、搜索状态翻转)都会重渲染整个网格。
  const renderDirectoryAction = useCallback((item: ConsumerDirectoryPackageActionProps['item']) => (
    <DirectoryPackageAction
      item={item}
      interactive={pinned.interactive}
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
      banner={<div className="c-directory__banner"><Boxes aria-hidden="true" />
        <div><h1>公开目录</h1><p>浏览官方 DLC 和社区 MOD，选择后可查看它们与当前角色卡是否兼容。</p></div>
      </div>}>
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
        layout="gallery"
        headingActions={<DirectoryScopeFilters
          scope={scope}
          installedScope={installedScope}
          onScopeChange={onScopeChange}
          onInstalledScopeChange={onInstalledScopeChange}
        />}
        title={hasActiveFilters ? '筛选结果' : '目录内容'}
        titleId="workshop-directory-title"
        hasActiveFilters={hasActiveFilters && scope !== 'installed'}
        emptyTitle={scopeEmpty?.title}
        emptyDescription={scopeEmpty?.description}
        loadStatus={collection.loading ? <p role="status" className="c-directory-load-status">正在加载更多内容…</p>
          : collection.failed ? <div role="alert">其余内容暂不可用。<button type="button" className="c-button c-button--outline" onClick={collection.retry}>重试加载</button></div>
          : null}
        renderAction={renderDirectoryAction}
        renderStatus={renderDirectoryStatus}
      />
      )}
      <span aria-atomic="true" aria-live="polite" className="sr-only">
        {`${collection.items.length} 项目录结果已加载`}
      </span>
    </ConsumerDirectoryLayout>
  );
}
