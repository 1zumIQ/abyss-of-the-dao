import 'server-only';

import { notFound } from 'next/navigation';
import { cache } from 'react';

import {
  WorkshopRegistryError,
} from '@daoyuan/registry/domain/errors';
import {
  consumerDirectoryPageCodec,
  consumerDirectoryPageEnvelopeSchemaV1,
  consumerExactReleasePageCodec,
  consumerExactReleasePageEnvelopeSchemaV1,
  consumerPackagePageCodec,
  consumerPackagePageEnvelopeSchemaV1,
  consumerPublisherPageCodec,
  consumerPublisherPageEnvelopeSchemaV1,
} from '@daoyuan/registry/domain/public-index-query';
import {
  packageListQueryCodec,
  publisherPackageListQueryCodec,
  type PackageListQueryScopeV1,
} from '@daoyuan/registry/domain/contracts';
import {
  loadWorkshopMaterializedRegistryContext,
} from '@/platform/registry/materialized-runtime';
import { parseWorkshopBrowserJsonForRsc } from '@daoyuan/workshop-client/server/browser-json';

function registryContext() {
  if (process.env.DAOYUAN_WORKSHOP_ZONE_ENABLED !== 'true') notFound();
  return loadWorkshopMaterializedRegistryContext();
}

export function isPublicRegistryNotFound(
  error: unknown,
): error is WorkshopRegistryError {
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
  tag: PackageListQueryScopeV1['tag'],
  cursor: string | null,
) => {
  const registry = (await registryContext()).query;
  return parseWorkshopBrowserJsonForRsc(
    consumerDirectoryPageEnvelopeSchemaV1,
    consumerDirectoryPageCodec.encode(await registry.getConsumerDirectoryPage(
      packageListQueryCodec.encode({
        query,
        type,
        tag,
        cursor,
        limit: 60,
      }),
    )),
  );
});

export const loadLatestPublicPackage = cache(async (packageId: string) => {
  const registry = (await registryContext()).query;
  return parseWorkshopBrowserJsonForRsc(
    consumerPackagePageEnvelopeSchemaV1,
    consumerPackagePageCodec.encode(registry.getConsumerPackagePage(packageId)),
  );
});

export const loadExactPublicPackageRelease = cache(async (
  packageId: string,
  version: string,
) => {
  const registry = (await registryContext()).query;
  return parseWorkshopBrowserJsonForRsc(
    consumerExactReleasePageEnvelopeSchemaV1,
    consumerExactReleasePageCodec.encode(
      registry.getConsumerExactReleasePage(packageId, version),
    ),
  );
});

export const loadPublicPublisher = cache(async (
  publisherId: string,
  cursor: string | null,
) => {
  const registry = (await registryContext()).query;
  return parseWorkshopBrowserJsonForRsc(
    consumerPublisherPageEnvelopeSchemaV1,
    consumerPublisherPageCodec.encode(await registry.getConsumerPublisherPage(
      publisherId,
      publisherPackageListQueryCodec.encode({ query: null, cursor, limit: 60 }),
    )),
  );
});
