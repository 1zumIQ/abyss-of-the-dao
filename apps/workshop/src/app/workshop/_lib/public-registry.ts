import 'server-only';

import { notFound } from 'next/navigation';
import { cache } from 'react';
import { z } from 'zod';

import {
  WorkshopRegistryError,
  packageListQueryCodec,
  packageListResponseDataSchemaV1,
  publicPackageDetailSchemaV1,
  publicPublisherDetailSchemaV1,
  publicPublisherSummarySchemaV1,
  publicReleaseAssetsProjectionSchemaV1,
  publicReleaseEntriesProjectionSchemaV1,
  publicReleaseHistorySchemaV1,
  publicReleaseOverviewSchemaV1,
  publicReleaseReadmeSchemaV1,
  publicReleaseRelationsProjectionSchemaV1,
  publicReleaseSummarySchemaV1,
  publisherPackageListQueryCodec,
  type PackageListQueryScopeV1,
} from '@/modules/registry/domain';
import { getWorkshopRegistryService } from '@/modules/registry/server';
import { parseWorkshopBrowserJsonForRsc } from '@/platform/browser-json';

const latestPackagePageSchema = z.object({
  detail: publicPackageDetailSchemaV1,
  history: publicReleaseHistorySchemaV1,
});

const exactReleasePageSchema = z.object({
  package: z.object({
    packageId: publicReleaseOverviewSchemaV1.shape.packageId,
    type: publicReleaseOverviewSchemaV1.shape.type,
    publisher: publicPublisherSummarySchemaV1.nullable(),
    latestRelease: publicReleaseSummarySchemaV1,
  }),
  release: publicReleaseOverviewSchemaV1,
  history: publicReleaseHistorySchemaV1,
});

const publisherPageSchema = z.object({
  publisher: publicPublisherDetailSchemaV1,
  packages: packageListResponseDataSchemaV1,
});

function registryService() {
  if (process.env.DAOYUAN_WORKSHOP_ZONE_ENABLED !== 'true') notFound();
  return getWorkshopRegistryService();
}

export function isPublicRegistryNotFound(error: unknown): boolean {
  return error instanceof WorkshopRegistryError && (
    error.code === 'PACKAGE_NOT_FOUND'
    || error.code === 'RELEASE_NOT_FOUND'
    || error.code === 'PUBLISHER_NOT_FOUND'
    || error.code === 'INVALID_CURSOR'
    || error.code === 'CURSOR_QUERY_MISMATCH'
  );
}

export const loadPublicPackageDirectory = cache(async (
  query: string | null,
  type: PackageListQueryScopeV1['type'],
  cursor: string | null,
) => parseWorkshopBrowserJsonForRsc(
  packageListResponseDataSchemaV1,
  await registryService().listPackages(packageListQueryCodec.encode({
    query,
    type,
    cursor,
    limit: 30,
  })),
));

export const loadLatestPublicPackage = cache(async (packageId: string) => (
  parseWorkshopBrowserJsonForRsc(
    latestPackagePageSchema,
    await registryService().getLatestPackagePage({ packageId }),
  )
));

export const loadExactPublicPackageRelease = cache(async (
  packageId: string,
  version: string,
) => parseWorkshopBrowserJsonForRsc(
  exactReleasePageSchema,
  await registryService().getExactReleasePage({ packageId, version }),
));

export const loadPublicReleaseReadme = cache(async (
  packageId: string,
  version: string,
) => parseWorkshopBrowserJsonForRsc(
  publicReleaseReadmeSchemaV1,
  await registryService().getReleaseReadme({ packageId, version }),
));

export const loadPublicReleaseEntries = cache(async (
  packageId: string,
  version: string,
) => parseWorkshopBrowserJsonForRsc(
  publicReleaseEntriesProjectionSchemaV1,
  await registryService().getReleaseEntries({ packageId, version }),
));

export const loadPublicReleaseAssets = cache(async (
  packageId: string,
  version: string,
) => parseWorkshopBrowserJsonForRsc(
  publicReleaseAssetsProjectionSchemaV1,
  await registryService().getReleaseAssets({ packageId, version }),
));

export const loadPublicReleaseRelations = cache(async (
  packageId: string,
  version: string,
) => parseWorkshopBrowserJsonForRsc(
  publicReleaseRelationsProjectionSchemaV1,
  await registryService().getReleaseRelations({ packageId, version }),
));

export const loadPublicPublisher = cache(async (
  publisherId: string,
  cursor: string | null,
) => parseWorkshopBrowserJsonForRsc(
  publisherPageSchema,
  await registryService().getPublisherPage(
    publisherId,
    publisherPackageListQueryCodec.encode({ query: null, cursor, limit: 30 }),
  ),
));
