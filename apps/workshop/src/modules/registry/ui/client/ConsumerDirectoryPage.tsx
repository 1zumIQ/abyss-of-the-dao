'use client';

import { useMemo } from 'react';
import { parseAsStringLiteral, useQueryState } from 'nuqs';

import { packageListQueryCodec } from '@/modules/registry/domain/contracts';
import { workshopDirectoryPath } from '@/modules/registry/domain/presentation';
import type {
  ConsumerRegistryActionSlots,
} from '@/modules/registry/ui/ConsumerRegistryActionSlots';
import { Boxes } from 'lucide-react';
import { ConsumerDirectoryLayout, DirectoryTypeFilters } from './ConsumerDirectoryLayout';

import { ConsumerMissingContent } from './ConsumerMissingContent';
import { ConsumerPackageDirectory } from './ConsumerPackageDirectory';
import { DirectoryMobileChrome } from './DirectoryMobileChrome';
import { useDirectoryQueryState } from './use-directory-query-state';
import { usePinnedDirectoryProjection } from './use-pinned-consumer-projection';
import { useDirectoryCollection } from './use-directory-collection';
import { useDirectoryEntrySearch, DirectoryEntrySearchStatus } from './use-directory-entry-search';

export function ConsumerDirectoryPage({
  actionSlots,
  initialProjection,
}: Readonly<{
  actionSlots: ConsumerRegistryActionSlots;
  initialProjection: unknown;
}>) {
  const {
    DirectoryPackageAction,
    DirectoryPackageStatus,
    RegistryStatus,
  } = actionSlots;
  const {
    query,
    setCursor,
    setQuery,
    setTag,
    setType,
  } = useDirectoryQueryState();
  const { type, tag } = query;
  // Legacy search cursors describe metadata-only results, not the expanded entry search.
  const cursor = query.query === null ? query.cursor : null;
  const registryQuery = useMemo(() => ({
    kind: 'directory' as const,
    query: packageListQueryCodec.encode({ cursor, type, tag, query: null, limit: 60 }),
  }), [cursor, tag, type]);
  const routeKey = workshopDirectoryPath({ ...query, cursor, query: null });
  const pinned = usePinnedDirectoryProjection({
    initialProjection: cursor === null && type === 'all' && tag === null ? initialProjection : null,
    query: registryQuery,
    routeKey,
  });
  const result = pinned.projection;
  const [sort, setSort] = useQueryState('sort', parseAsStringLiteral(['latest', 'downloads'] as const).withDefault('latest'));
  const collection = useDirectoryCollection(result, registryQuery);
  const entrySearch = useDirectoryEntrySearch(collection.items, query.query);
  const hasActiveFilters = query.query !== null || query.type !== 'all' || query.tag !== null;

  return (
    <ConsumerDirectoryLayout query={query} setQuery={setQuery} setTag={setTag} setType={setType}
      source={pinned.source} mobileChrome={<DirectoryMobileChrome />}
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
          {query.cursor ? <button className="c-button c-button--outline" type="button"
            onClick={() => setCursor(null)}>
            回到首页
          </button> : null}
        </div>
      ) : (
      <>
      <DirectoryEntrySearchStatus search={entrySearch} />
      <ConsumerPackageDirectory
        items={entrySearch.items}
        sortable
        sort={sort}
        onSortChange={(value) => { if (value === 'downloads') setCursor(null); void setSort(value); }}
        emptyPending={entrySearch.loading || entrySearch.remaining > 0 || entrySearch.failed > 0}
        collectionPending={collection.loading || collection.failed}
        layout="gallery"
        headingActions={<DirectoryTypeFilters query={query} setType={setType} />}
        title={hasActiveFilters ? '筛选结果' : '最新发布'}
        titleId="workshop-directory-title"
        hasActiveFilters={hasActiveFilters}
        pagination={collection.loading ? <p role="status" className="c-directory-load-status">正在加载更多内容…</p>
          : collection.failed ? <div role="alert">其余内容暂不可用。<button type="button" className="c-button c-button--outline" onClick={collection.retry}>重试加载</button></div>
          : query.cursor ? <button type="button" className="c-button c-button--outline" onClick={() => setCursor(null)}>回到目录开头</button> : null}
        renderAction={(item) => (
          <DirectoryPackageAction
            item={item}
            interactive={pinned.interactive}
          />
        )}
        renderStatus={(item) => (
          <DirectoryPackageStatus
            item={item}
            interactive={pinned.interactive}
          />
        )}
      />
      </>
      )}
      <span aria-atomic="true" aria-live="polite" className="sr-only">
        {`${collection.items.length} 项目录结果已加载`}
      </span>
    </ConsumerDirectoryLayout>
  );
}
