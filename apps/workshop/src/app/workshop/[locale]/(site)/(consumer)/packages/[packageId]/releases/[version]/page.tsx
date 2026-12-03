import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { DEFAULT_LOCALE, parseLocale } from '@daoyuan/i18n/core';
import {
  decodeCanonicalWorkshopRouteSegment,
  workshopExactReleasePagePath,
} from '@daoyuan/content/workshop-identity';

import { consumerExactReleasePageCodec } from '@daoyuan/registry/domain/public-index-query';
import { ConsumerExactReleasePage } from '@daoyuan/registry/ui/client/ConsumerExactReleasePage';
import {
  readWorkshopRuntimeEnvironment,
} from '@daoyuan/schema/workshop-runtime-environment';

import {
  isPublicRegistryNotFound,
  loadExactPublicPackageRelease,
} from '../../../../../../../_lib/public-registry';
import { createWorkshopPageMetadata } from '../../../../../../../_lib/workshop-metadata';

interface ExactReleasePageProps {
  params: Promise<{ locale: string; packageId: string; version: string }>;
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
  const locale = parseLocale(route.locale) ?? DEFAULT_LOCALE;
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
    locale,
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
    <ConsumerExactReleasePage
      initialProjection={projection}
      packageId={packageId}
      version={version}
    />
  );
}
