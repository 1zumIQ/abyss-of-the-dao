import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import {
  parseDirectorySearchParams,
  type DirectorySearchParams,
} from '@/modules/registry/domain/presentation';
import {
  WorkshopPreviewConsumerDirectoryPage,
} from '@/modules/local-preview/ui/session/WorkshopPreviewConsumerDirectoryPage';
import {
  readWorkshopRuntimeEnvironment,
} from '#workshop/provider/runtime-environment';

import {
  isPublicRegistryNotFound,
  loadPublicPackageDirectory,
} from '../_lib/public-registry';
import { createWorkshopPageMetadata } from '../_lib/workshop-metadata';

export const metadata: Metadata = createWorkshopPageMetadata(
  {
    publicSiteOrigin: process.env.PUBLIC_SITE_ORIGIN,
    runtimeEnvironment: readWorkshopRuntimeEnvironment(process.env) ?? undefined,
  },
  '/workshop',
  {
    title: '公开目录',
    description: '浏览《道渊》官方 DLC 与社区 MOD，查看版本、依赖和内容说明。',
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
  return (
    <WorkshopPreviewConsumerDirectoryPage
      initialProjection={result}
      query={query}
    />
  );
}
