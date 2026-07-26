'use client';

import { useMemo } from 'react';

import {
  packageListQueryCodec,
  workshopDirectoryPath,
  type PublicDirectoryQuery,
} from '@/modules/registry/domain';
import {
  DirectoryFilters,
  DirectoryPagination,
  PackageDirectory,
} from '@/modules/registry/ui';
import { PageIntro } from '@/modules/shell/static-ui';

import { ConsumerMissingContent } from './ConsumerMissingContent';
import { DirectoryMobileChrome } from './DirectoryMobileChrome';
import { DirectoryPackageIntentAction } from './PackageIntentActions';
import { usePinnedDirectoryProjection } from './use-pinned-consumer-projection';

export function ConsumerDirectoryPage({
  initialProjection,
  query,
}: Readonly<{
  initialProjection: unknown;
  query: PublicDirectoryQuery;
}>) {
  const workerQuery = useMemo(() => ({
    kind: 'directory' as const,
    query: packageListQueryCodec.encode({ ...query, limit: 30 }),
  }), [query]);
  const routeKey = workshopDirectoryPath(query);
  const pinned = usePinnedDirectoryProjection({
    initialProjection,
    query: workerQuery,
    routeKey,
  });
  const result = pinned.projection;
  if (result === null) {
    return (
      <>
        <DirectoryMobileChrome query={query} />
        <ConsumerMissingContent
          checking={pinned.status === 'loading'}
          unavailable={pinned.unavailable}
        />
      </>
    );
  }
  const hasActiveFilters = query.query !== null || query.type !== 'all';

  return (
    <div
      className="l-container l-stack l-stack--lg"
      data-registry-source={pinned.source}
    >
      <DirectoryMobileChrome query={query} />
      <PageIntro
        landing
        title="公开目录"
        description="浏览官方 DLC 和社区 MOD，选择后可查看它们与当前角色卡是否兼容。"
      />
      <DirectoryFilters key={routeKey} query={query} />
      <section className="l-stack" aria-labelledby="workshop-directory-title">
        <div className="c-pub-list-head">
          <h2 id="workshop-directory-title">
            {hasActiveFilters ? '筛选结果' : '最新发布'}
          </h2>
          <span className="c-pub-list-head__count">{result.items.length} 项</span>
        </div>
        <PackageDirectory
          items={result.items}
          hasActiveFilters={hasActiveFilters}
          renderAction={(item) => (
            <DirectoryPackageIntentAction
              item={item}
              interactive={pinned.interactive}
              status={pinned.status}
            />
          )}
        />
        <DirectoryPagination query={query} nextCursor={result.nextCursor} />
      </section>
    </div>
  );
}
