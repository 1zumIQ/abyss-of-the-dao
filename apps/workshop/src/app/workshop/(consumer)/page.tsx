import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import {
  parseDirectorySearchParams,
  type DirectorySearchParams,
} from '@/modules/registry/domain';
import { ConsumerDirectoryPage } from '@/modules/registry/ui/client';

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
  return <ConsumerDirectoryPage initialProjection={result} query={query} />;
}
