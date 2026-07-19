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

import {
  isPublicRegistryNotFound,
  loadPublicPackageDirectory,
} from './_lib/public-registry';
import { createWorkshopPageMetadata } from './_lib/workshop-metadata';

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
    <>
      <section className="c-directory-hero">
        <div className="c-directory-hero__inner">
          <p className="c-directory-hero__eyebrow">DaoYuan Workshop</p>
          <h1>让每个世界，<span>都有迹可循。</span></h1>
          <p className="c-directory-hero__description">
            发现由道渊官方与社区作者创作的内容包。每个版本经过审核、
            冻结发布，并以平台签名证明它来自同一条可信发布链。
          </p>
          <ul className="c-directory-hero__proofs" aria-label="发布保障">
            <li>逐版本审核</li>
            <li>SemVer 依赖</li>
            <li>Ed25519 签名</li>
            <li>不可变归档</li>
          </ul>
        </div>
      </section>

      <div className="c-directory-page">
        <div className="c-directory-toolbar">
          <div className="c-directory-toolbar__heading">
            <p>Published packages</p>
            <h2>{hasActiveFilters ? '筛选结果' : '最新发布'}</h2>
          </div>
        </div>
        <DirectoryFilters query={query} />
        <PackageDirectory items={result.items} hasActiveFilters={hasActiveFilters} />
        <DirectoryPagination query={query} nextCursor={result.nextCursor} />
      </div>
    </>
  );
}
