import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import {
  decodeCanonicalWorkshopRouteSegment,
  workshopExactReleasePagePath,
} from '@daoyuan/catalog/embed/protocol/workshop-entry-index';

import { consumerExactReleasePageCodec } from '@/modules/registry/domain/public-index-query';
import {
  WorkshopPreviewConsumerExactReleasePage,
} from '@/modules/local-preview/ui/session/WorkshopPreviewConsumerExactReleasePage';
import {
  readWorkshopRuntimeEnvironment,
} from '#workshop/provider/runtime-environment';

import {
  isPublicRegistryNotFound,
  loadExactPublicPackageRelease,
} from '../../../../../../../_lib/public-registry';
import { createWorkshopPageMetadata } from '../../../../../../../_lib/workshop-metadata';

interface ExactReleasePageProps {
  params: Promise<{ packageId: string; version: string }>;
}

export const revalidate = 31_536_000;

export function generateStaticParams() {
  return [];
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
  const route = await params;
  const packageId = decodeCanonicalWorkshopRouteSegment(route.packageId);
  const version = decodeCanonicalWorkshopRouteSegment(route.version);
  if (packageId === null || version === null) notFound();
  const projection = await exactReleasePageData(packageId, version);
  const { release } = consumerExactReleasePageCodec.decode(projection).data;
  return createWorkshopPageMetadata(
    {
      publicSiteOrigin: process.env.PUBLIC_SITE_ORIGIN,
      runtimeEnvironment: readWorkshopRuntimeEnvironment(process.env) ?? undefined,
    },
    workshopExactReleasePagePath(release.packageId, release.version),
    {
      title: `${release.displayName} v${release.version}`,
      description: release.summary,
    },
  );
}

export default async function ExactReleasePage({ params }: ExactReleasePageProps) {
  const route = await params;
  const packageId = decodeCanonicalWorkshopRouteSegment(route.packageId);
  const version = decodeCanonicalWorkshopRouteSegment(route.version);
  if (packageId === null || version === null) notFound();
  const projection = await exactReleasePageData(
    packageId,
    version,
  );
  return (
    <WorkshopPreviewConsumerExactReleasePage
      initialProjection={projection}
      packageId={packageId}
      version={version}
    />
  );
}
