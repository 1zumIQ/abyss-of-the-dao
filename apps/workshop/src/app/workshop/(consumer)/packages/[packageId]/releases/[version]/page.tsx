import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';

import { workshopExactReleasePagePath } from '@/modules/registry/domain';
import { PackageReleaseView } from '@/modules/registry/server-ui';

import {
  isPublicRegistryNotFound,
  loadExactPublicPackageRelease,
} from '../../../../../_lib/public-registry';
import { createWorkshopPageMetadata } from '../../../../../_lib/workshop-metadata';
import {
  PublicReleaseAssetsSection,
  PublicReleaseEntriesSection,
  PublicReleaseReadmeSection,
  PublicReleaseRelationsSection,
} from '../../../../../_components/PublicReleaseSections';

interface ExactReleasePageProps {
  params: Promise<{ packageId: string; version: string }>;
}

async function exactReleasePageData(packageId: string, version: string) {
  try {
    return await loadExactPublicPackageRelease(packageId, version);
  } catch (error) {
    if (isPublicRegistryNotFound(error)) notFound();
    throw error;
  }
}

export async function generateMetadata({
  params,
}: ExactReleasePageProps): Promise<Metadata> {
  const { packageId, version } = await params;
  const { release } = await exactReleasePageData(packageId, version);
  return createWorkshopPageMetadata(
    {
      publicSiteOrigin: process.env.PUBLIC_SITE_ORIGIN,
      vercelEnvironment: process.env.VERCEL_ENV,
    },
    workshopExactReleasePagePath(release.packageId, release.version),
    {
      title: `${release.displayName} v${release.version}`,
      description: release.summary,
    },
  );
}

export default async function ExactReleasePage({ params }: ExactReleasePageProps) {
  const { packageId, version } = await params;
  const { package: workshopPackage, release, history } = await exactReleasePageData(
    packageId,
    version,
  );
  return (
    <PackageReleaseView
      release={release}
      publisher={workshopPackage.publisher}
      history={history}
      isLatest={release.version === workshopPackage.latestRelease?.version}
      readme={(
        <Suspense fallback={<p>正在加载版本说明…</p>}>
          <PublicReleaseReadmeSection packageId={packageId} version={version} />
        </Suspense>
      )}
      entries={(
        <Suspense fallback={<p>正在加载条目清单…</p>}>
          <PublicReleaseEntriesSection packageId={packageId} version={version} />
        </Suspense>
      )}
      assets={(
        <Suspense fallback={<p>正在加载资源清单…</p>}>
          <PublicReleaseAssetsSection packageId={packageId} version={version} />
        </Suspense>
      )}
      relations={(
        <Suspense fallback={<p>正在加载依赖关系…</p>}>
          <PublicReleaseRelationsSection packageId={packageId} version={version} />
        </Suspense>
      )}
    />
  );
}
