'use client';

import { useMemo } from 'react';

import { packageListQueryCodec } from '@/modules/registry/domain/contracts';
import { workshopDirectoryPath } from '@/modules/registry/domain/presentation';
import { DirectoryFilters } from '@/modules/registry/ui/DirectoryFilters';
import { DirectoryPagination } from '@/modules/registry/ui/DirectoryPagination';
import type {
  ConsumerRegistryActionSlots,
} from '@/modules/registry/ui/ConsumerRegistryActionSlots';
import { PageIntro } from '@/modules/shell/static-ui';

import { ConsumerMissingContent } from './ConsumerMissingContent';
import { DirectoryMobileChrome } from './DirectoryMobileChrome';
import { VirtualizedPackageDirectory } from './VirtualizedPackageDirectory';
import { useDirectoryQueryState } from './use-directory-query-state';
import { usePinnedDirectoryProjection } from './use-pinned-consumer-projection';
import { useRegistryPaginationFocus } from './useRegistryPaginationFocus';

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
    isDefault,
    setCursor,
    setQuery,
    setType,
  } = useDirectoryQueryState();
  const registryQuery = useMemo(() => ({
    kind: 'directory' as const,
    query: packageListQueryCodec.encode({ ...query, limit: 60 }),
  }), [query]);
  const routeKey = workshopDirectoryPath(query);
  const pinned = usePinnedDirectoryProjection({
    initialProjection: isDefault ? initialProjection : null,
    query: registryQuery,
    routeKey,
  });
  const result = pinned.projection;
  const paginationFocus = useRegistryPaginationFocus({
    announcement: `下一页 ${result?.items.length ?? 0} 项目录结果已加载`,
    currentPath: routeKey,
    onSelectPage: setCursor,
    ready: result !== null,
    targetId: 'workshop-directory-title',
  });
  if (result === null) {
    return (
      <>
        <DirectoryMobileChrome />
        <ConsumerMissingContent
          checking={pinned.status === 'loading'}
          failureReason={pinned.failureReason}
          onRetry={pinned.retry}
          unavailable={pinned.unavailable}
        />
      </>
    );
  }
  const hasActiveFilters = query.query !== null || query.type !== 'all';

  return (
    <div
      className="l-container l-stack"
      data-registry-source={pinned.source}
      onClickCapture={paginationFocus.onClickCapture}
    >
      <DirectoryMobileChrome />
      <PageIntro
        compact
        landing
        title="公开目录"
        description="浏览官方 DLC 和社区 MOD，选择后可查看它们与当前角色卡是否兼容。"
      />
      <RegistryStatus
        failureCategory={pinned.failureCategory}
        interactive={pinned.interactive}
        onRetry={pinned.retry}
        status={pinned.status}
      />
      <DirectoryFilters
        key={routeKey}
        query={query}
        setQuery={setQuery}
        setType={setType}
      />
      <section className="l-stack" aria-labelledby="workshop-directory-title">
        <div className="c-pub-list-head">
          <h2 id="workshop-directory-title" tabIndex={-1}>
            {hasActiveFilters ? '筛选结果' : '最新发布'}
          </h2>
          <span className="c-pub-list-head__count">{result.items.length} 项</span>
        </div>
        <VirtualizedPackageDirectory
          items={result.items}
          hasActiveFilters={hasActiveFilters}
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
        <DirectoryPagination
          query={query}
          nextCursor={result.nextCursor}
        />
        <span aria-atomic="true" aria-live="polite" className="sr-only">
          {paginationFocus.liveMessage}
        </span>
      </section>
    </div>
  );
}
