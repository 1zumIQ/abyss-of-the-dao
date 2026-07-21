'use client';

import { Badge } from '@daoyuan/ui/badge';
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
      <ConsumerMissingContent
        checking={pinned.status === 'loading'}
        unavailable={pinned.unavailable}
      />
    );
  }
  const hasActiveFilters = query.query !== null || query.type !== 'all';

  return (
    <div
      className="l-container l-stack l-stack--lg"
      data-registry-source={pinned.source}
    >
      <PageIntro
        title="公开目录"
        description="浏览《道渊》官方 DLC 与社区 MOD，并把选择加入本标签页的本地预览。"
      />
      <ul className="c-pub-proofs" aria-label="发布保障">
        <li><Badge variant="outline">审核发布</Badge></li>
        <li><Badge variant="outline">语义化版本依赖</Badge></li>
        <li><Badge variant="outline">Ed25519 签名</Badge></li>
        <li><Badge variant="outline">不可变归档</Badge></li>
      </ul>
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
