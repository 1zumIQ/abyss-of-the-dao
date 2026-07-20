import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';

import { workshopPackagePagePath } from '@/modules/registry/domain';
import {
  PackageReleaseView,
  PackageWithoutInstallableReleaseView,
} from '@/modules/registry/server-ui';

import {
  isPublicRegistryNotFound,
  loadLatestPublicPackage,
} from '../../../_lib/public-registry';
import { createWorkshopPageMetadata } from '../../../_lib/workshop-metadata';
import {
  PublicReleaseAssetsSection,
  PublicReleaseEntriesSection,
  PublicReleaseReadmeSection,
  PublicReleaseRelationsSection,
} from '../../../_components/PublicReleaseSections';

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
  const latestRelease = detail.latestRelease;
  return createWorkshopPageMetadata(
    {
      publicSiteOrigin: process.env.PUBLIC_SITE_ORIGIN,
      vercelEnvironment: process.env.VERCEL_ENV,
    },
    workshopPackagePagePath(detail.packageId),
    {
      title: latestRelease?.displayName ?? detail.packageId,
      description: latestRelease?.summary
        ?? '这个 package 当前没有可安装版本，历史版本仅供只读诊断。',
    },
  );
}

export default async function PackagePage({ params }: PackagePageProps) {
  const { packageId } = await params;
  const { detail, history } = await packagePageData(packageId);
  const release = detail.latestRelease;
  if (release === null) {
    return (
      <PackageWithoutInstallableReleaseView
        packageId={detail.packageId}
        type={detail.type}
        publisher={detail.publisher}
        history={history}
      />
    );
  }
  return (
    <PackageReleaseView
      release={release}
      publisher={detail.publisher}
      history={history}
      isLatest
      readme={(
        <Suspense fallback={<p>正在加载版本说明…</p>}>
          <PublicReleaseReadmeSection packageId={packageId} version={release.version} />
        </Suspense>
      )}
      entries={(
        <Suspense fallback={<p>正在加载条目清单…</p>}>
          <PublicReleaseEntriesSection packageId={packageId} version={release.version} />
        </Suspense>
      )}
      assets={(
        <Suspense fallback={<p>正在加载资源清单…</p>}>
          <PublicReleaseAssetsSection packageId={packageId} version={release.version} />
        </Suspense>
      )}
      relations={(
        <Suspense fallback={<p>正在加载依赖关系…</p>}>
          <PublicReleaseRelationsSection packageId={packageId} version={release.version} />
        </Suspense>
      )}
    />
  );
}
