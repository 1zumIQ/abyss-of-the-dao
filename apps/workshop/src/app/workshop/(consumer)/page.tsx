import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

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

export const dynamic = 'force-dynamic';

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

/**
 * Renders only the default directory projection. Filters, search, and keyset
 * pagination live in the client URL state (nuqs), so route changes never
 * re-render the page. The route stays dynamic: a fixed-route `revalidate`
 * would force a build-time Registry read on the Vercel line (Next prerenders
 * fixed ISR routes), so the directory cannot participate in page caching;
 * package, release, and publisher routes below use on-demand ISR instead.
 */
export default async function WorkshopDirectoryPage() {
  let result;
  try {
    result = await loadPublicPackageDirectory(null, 'all', null);
  } catch (error) {
    if (isPublicRegistryNotFound(error)) notFound();
    throw error;
  }
  return (
    <WorkshopPreviewConsumerDirectoryPage
      initialProjection={result}
    />
  );
}
