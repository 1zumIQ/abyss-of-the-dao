import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import {
  consumerExactReleasePageCodec,
  workshopExactReleasePagePath,
} from '@/modules/registry/domain';
import { ConsumerExactReleasePage } from '@/modules/registry/ui/client';

import {
  isPublicRegistryNotFound,
  loadExactPublicPackageRelease,
} from '../../../../../_lib/public-registry';
import { createWorkshopPageMetadata } from '../../../../../_lib/workshop-metadata';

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
  const projection = await exactReleasePageData(packageId, version);
  const { release } = consumerExactReleasePageCodec.decode(projection).data;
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
  const projection = await exactReleasePageData(
    packageId,
    version,
  );
  return (
    <ConsumerExactReleasePage
      initialProjection={projection}
      packageId={packageId}
      version={version}
    />
  );
}
