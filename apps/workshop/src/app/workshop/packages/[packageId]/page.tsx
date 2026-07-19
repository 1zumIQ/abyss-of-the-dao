import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';

import { workshopPackagePagePath } from '@/modules/registry/domain';
import { PackageReleaseView } from '@/modules/registry/server-ui';

import {
  isPublicRegistryNotFound,
  loadLatestPublicPackage,
} from '../../_lib/public-registry';
import { createWorkshopPageMetadata } from '../../_lib/workshop-metadata';
import {
  PublicReleaseAssetsSection,
  PublicReleaseEntriesSection,
  PublicReleaseReadmeSection,
  PublicReleaseRelationsSection,
} from '../../_components/PublicReleaseSections';

interface PackagePageProps {
  params: Promise<{ packageId: string }>;
}

async function packagePageData(packageId: string) {
  try {
    return await loadLatestPublicPackage(packageId);
  } catch (error) {
    if (isPublicRegistryNotFound(error)) notFound();
    throw error;
  }
}

export async function generateMetadata({ params }: PackagePageProps): Promise<Metadata> {
  const { packageId } = await params;
  const { detail } = await packagePageData(packageId);
  return createWorkshopPageMetadata(
    {
      publicSiteOrigin: process.env.PUBLIC_SITE_ORIGIN,
      vercelEnvironment: process.env.VERCEL_ENV,
    },
    workshopPackagePagePath(detail.packageId),
    {
      title: detail.latestRelease.displayName,
      description: detail.latestRelease.summary,
    },
  );
}

export default async function PackagePage({ params }: PackagePageProps) {
  const { packageId } = await params;
  const { detail, history } = await packagePageData(packageId);
  return (
    <PackageReleaseView
      release={detail.latestRelease}
      publisher={detail.publisher}
      history={history}
      isLatest
      readme={(
        <Suspense fallback={<p>正在加载版本说明…</p>}>
          <PublicReleaseReadmeSection packageId={packageId} version={detail.latestRelease.version} />
        </Suspense>
      )}
      entries={(
        <Suspense fallback={<p>正在加载条目清单…</p>}>
          <PublicReleaseEntriesSection packageId={packageId} version={detail.latestRelease.version} />
        </Suspense>
      )}
      assets={(
        <Suspense fallback={<p>正在加载资源清单…</p>}>
          <PublicReleaseAssetsSection packageId={packageId} version={detail.latestRelease.version} />
        </Suspense>
      )}
      relations={(
        <Suspense fallback={<p>正在加载依赖关系…</p>}>
          <PublicReleaseRelationsSection packageId={packageId} version={detail.latestRelease.version} />
        </Suspense>
      )}
    />
  );
}
