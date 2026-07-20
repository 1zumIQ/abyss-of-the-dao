import 'server-only';

import { notFound } from 'next/navigation';
import { cache } from 'react';

import {
  WorkshopRegistryError,
  packageListQueryCodec,
  packageListResponseDataSchemaV1,
  publicReleaseReadmeSchemaV1,
  publisherPackageListQueryCodec,
  type PackageListQueryScopeV1,
} from '@/modules/registry/domain';
import {
  loadWorkshopMaterializedRegistryContext,
  loadWorkshopMaterializedReleaseDocument,
  materializedExactReleasePageSchemaV1,
  materializedLatestPackagePageSchemaV1,
  materializedPublisherPageSchemaV1,
  materializedReleaseAssetsSchemaV1,
  materializedReleaseEntriesSchemaV1,
  materializedReleaseRelationsSchemaV1,
} from '@/modules/registry/server';
import { parseWorkshopBrowserJsonForRsc } from '@/platform/browser-json';

function registryContext() {
  if (process.env.DAOYUAN_WORKSHOP_ZONE_ENABLED !== 'true') notFound();
  return loadWorkshopMaterializedRegistryContext();
}

function releaseDocument(packageId: string, version: string) {
  if (process.env.DAOYUAN_WORKSHOP_ZONE_ENABLED !== 'true') notFound();
  return loadWorkshopMaterializedReleaseDocument(packageId, version);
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
) => {
  const registry = (await registryContext()).query;
  return parseWorkshopBrowserJsonForRsc(
    packageListResponseDataSchemaV1,
    await registry.listPackages(packageListQueryCodec.encode({
      query,
      type,
      cursor,
      limit: 30,
    })),
  );
});

export const loadLatestPublicPackage = cache(async (packageId: string) => {
  const registry = (await registryContext()).query;
  return parseWorkshopBrowserJsonForRsc(
    materializedLatestPackagePageSchemaV1,
    registry.getLatestPackagePage(packageId),
  );
});

export const loadExactPublicPackageRelease = cache(async (
  packageId: string,
  version: string,
) => {
  const registry = (await registryContext()).query;
  return parseWorkshopBrowserJsonForRsc(
    materializedExactReleasePageSchemaV1,
    registry.getExactReleasePage(packageId, version),
  );
});

export const loadPublicReleaseReadme = cache(async (
  packageId: string,
  version: string,
) => parseWorkshopBrowserJsonForRsc(
  publicReleaseReadmeSchemaV1,
  (await releaseDocument(packageId, version)).readme,
));

export const loadPublicReleaseEntries = cache(async (
  packageId: string,
  version: string,
) => parseWorkshopBrowserJsonForRsc(
  materializedReleaseEntriesSchemaV1,
  (await releaseDocument(packageId, version)).entries,
));

export const loadPublicReleaseAssets = cache(async (
  packageId: string,
  version: string,
) => parseWorkshopBrowserJsonForRsc(
  materializedReleaseAssetsSchemaV1,
  (await releaseDocument(packageId, version)).assets,
));

export const loadPublicReleaseRelations = cache(async (
  packageId: string,
  version: string,
) => parseWorkshopBrowserJsonForRsc(
  materializedReleaseRelationsSchemaV1,
  (await releaseDocument(packageId, version)).relations,
));

export const loadPublicPublisher = cache(async (
  publisherId: string,
  cursor: string | null,
) => {
  const registry = (await registryContext()).query;
  return parseWorkshopBrowserJsonForRsc(
    materializedPublisherPageSchemaV1,
    await registry.getPublisherPage(
      publisherId,
      publisherPackageListQueryCodec.encode({ query: null, cursor, limit: 30 }),
    ),
  );
});
