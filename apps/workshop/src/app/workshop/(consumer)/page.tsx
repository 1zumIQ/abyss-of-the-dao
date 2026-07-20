import { Badge } from '@daoyuan/ui/badge';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import {
  parseDirectorySearchParams,
  type DirectorySearchParams,
} from '@/modules/registry/domain';
import {
  DirectoryFilters,
  DirectoryPagination,
  PackageDirectory,
} from '@/modules/registry/ui';
import { PageIntro } from '@/modules/shell/static-ui';

import {
  isPublicRegistryNotFound,
  loadPublicPackageDirectory,
} from '../_lib/public-registry';
import { createWorkshopPageMetadata } from '../_lib/workshop-metadata';

export const metadata: Metadata = createWorkshopPageMetadata(
  {
    publicSiteOrigin: process.env.PUBLIC_SITE_ORIGIN,
    vercelEnvironment: process.env.VERCEL_ENV,
  },
  '/workshop',
  {
    title: '公开目录',
    description: '浏览经过审核、按版本发布并可验证签名的《道渊》DLC 与社区 MOD。',
  },
);

export default async function WorkshopDirectoryPage({
  searchParams,
}: {
  searchParams: Promise<DirectorySearchParams>;
}) {
  let query;
  try {
    query = parseDirectorySearchParams(await searchParams);
  } catch {
    notFound();
  }
  let result;
  try {
    result = await loadPublicPackageDirectory(
      query.query,
      query.type,
      query.cursor,
    );
  } catch (error) {
    if (isPublicRegistryNotFound(error)) notFound();
    throw error;
  }
  const hasActiveFilters = query.query !== null || query.type !== 'all';

  return (
    <div className="l-container l-stack l-stack--lg">
      <PageIntro
        title="公开目录"
        description="浏览和下载《道渊》官方 DLC 与社区 MOD。所有发布版本都经过审核与签名，可以验证完整性。"
      />
      <ul className="c-pub-proofs" aria-label="发布保障">
        <li><Badge variant="outline">审核发布</Badge></li>
        <li><Badge variant="outline">语义化版本依赖</Badge></li>
        <li><Badge variant="outline">Ed25519 签名</Badge></li>
        <li><Badge variant="outline">不可变归档</Badge></li>
      </ul>
      <DirectoryFilters query={query} />
      <section className="l-stack" aria-labelledby="workshop-directory-title">
        <div className="c-pub-list-head">
          <h2 id="workshop-directory-title">
            {hasActiveFilters ? '筛选结果' : '最新发布'}
          </h2>
          <span className="c-pub-list-head__count">{result.items.length} 项</span>
        </div>
        <PackageDirectory items={result.items} hasActiveFilters={hasActiveFilters} />
        <DirectoryPagination query={query} nextCursor={result.nextCursor} />
      </section>
    </div>
  );
}
