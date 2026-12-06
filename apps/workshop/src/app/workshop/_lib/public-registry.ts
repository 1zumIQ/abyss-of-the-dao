import 'server-only';

import { notFound } from 'next/navigation';
import { cache } from 'react';

import {
  WorkshopRegistryError,
} from '@daoyuan/registry/domain/errors';
import {
  consumerDirectoryPageCodec,
  consumerExactReleasePageCodec,
  consumerPackagePageCodec,
  consumerPublisherPageCodec,
} from '@daoyuan/registry/domain/public-index-query';
import {
  packageListQueryCodec,
  publisherPackageListQueryCodec,
  type PackageListQueryScopeV1,
} from '@daoyuan/registry/domain/contracts';
import {
  loadWorkshopMaterializedRegistryContext,
} from '@/platform/registry/materialized-runtime';
import { assertWorkshopBrowserJsonSize } from '@daoyuan/workshop-client/server/browser-json';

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
  return assertWorkshopBrowserJsonSize(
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
  return assertWorkshopBrowserJsonSize(
    consumerPackagePageCodec.encode(registry.getConsumerPackagePage(packageId)),
  );
});

export const loadExactPublicPackageRelease = cache(async (
  packageId: string,
  version: string,
) => {
  const registry = (await registryContext()).query;
  return assertWorkshopBrowserJsonSize(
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
  return assertWorkshopBrowserJsonSize(
    consumerPublisherPageCodec.encode(await registry.getConsumerPublisherPage(
      publisherId,
      publisherPackageListQueryCodec.encode({ query: null, cursor, limit: 60 }),
    )),
  );
});
