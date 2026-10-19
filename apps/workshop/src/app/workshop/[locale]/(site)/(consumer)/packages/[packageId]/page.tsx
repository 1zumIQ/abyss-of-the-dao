import type { Metadata } from 'next';
import { DEFAULT_LOCALE, parseLocale, translate } from '@daoyuan/i18n/core';
import { notFound } from 'next/navigation';
import {
  decodeCanonicalWorkshopRouteSegment,
  workshopPackagePagePath,
} from '@daoyuan/catalog/embed/protocol/workshop-entry-index';

import { consumerPackagePageCodec } from '@/modules/registry/domain/public-index-query';
import { messages } from '@/modules/shell/application-messages';
import {
  WorkshopPreviewConsumerPackagePage,
} from '@/modules/local-preview/ui/session/WorkshopPreviewConsumerPackagePage';
import {
  readWorkshopRuntimeEnvironment,
} from '#workshop/provider/runtime-environment';

import {
  isPublicRegistryNotFound,
  loadLatestPublicPackage,
} from '../../../../../_lib/public-registry';
import { createWorkshopPageMetadata } from '../../../../../_lib/workshop-metadata';

interface PackagePageProps {
  params: Promise<{ locale: string; packageId: string }>;
}

export const revalidate = 31_536_000;

export function generateStaticParams() {
  return [];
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
  const { packageId: routePackageId, locale: routeLocale } = await params;
  const locale = parseLocale(routeLocale) ?? DEFAULT_LOCALE;
  const packageId = decodeCanonicalWorkshopRouteSegment(routePackageId);
  if (packageId === null) notFound();
  const projection = await packagePageData(packageId);
  const { detail } = consumerPackagePageCodec.decode(projection).data;
  const latestRelease = detail.latestRelease;
  return createWorkshopPageMetadata(
    {
      publicSiteOrigin: process.env.PUBLIC_SITE_ORIGIN,
      runtimeEnvironment: readWorkshopRuntimeEnvironment(process.env) ?? undefined,
    },
    workshopPackagePagePath(detail.packageId),
    {
      title: latestRelease?.displayName ?? detail.packageId,
      description: latestRelease?.summary
        ?? translate(messages, locale, 'metadata.noSelectableVersion'),
    },
  );
}

export default async function PackagePage({ params }: PackagePageProps) {
  const routePackageId = (await params).packageId;
  const packageId = decodeCanonicalWorkshopRouteSegment(routePackageId);
  if (packageId === null) notFound();
  const projection = await packagePageData(packageId);
  return (
    <WorkshopPreviewConsumerPackagePage
      initialProjection={projection}
      packageId={packageId}
    />
  );
}
