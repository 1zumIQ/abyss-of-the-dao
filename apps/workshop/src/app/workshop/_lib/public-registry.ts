import 'server-only';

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
  DEFAULT_PACKAGE_LIST_PAGE_SIZE,
  type PackageListQueryScopeV1,
} from '@daoyuan/registry/domain/contracts';
import {
  loadWorkshopMaterializedRegistryContext,
} from '@/platform/registry/materialized-runtime';
import { assertWorkshopBrowserJsonSize } from '@daoyuan/workshop-client/server/browser-json';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

import { requireWorkshopZone } from './private-page-loader';

function registryContext() {
  requireWorkshopZone();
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

// Each loader returns its codec's current Envelope, validated while encoding.
// Pages hand it to the client, which decodes it; metadata reads its data as is.
export const loadPublicPackageDirectory = cache((
  query: string | null,
  type: PackageListQueryScopeV1['type'],
  tag: PackageListQueryScopeV1['tag'],
  cursor: string | null,
) => runPromise(Effect.gen(function* () {
  const registry = (yield* portStep(() => registryContext())).query;
  return assertWorkshopBrowserJsonSize(
    consumerDirectoryPageCodec.encode((yield* portStep(() => registry.getConsumerDirectoryPage(
      packageListQueryCodec.encode({
        query,
        type,
        tag,
        cursor,
        limit: DEFAULT_PACKAGE_LIST_PAGE_SIZE,
      }),
    )))),
  );
})));

export const loadLatestPublicPackage = cache((packageId: string) => runPromise(Effect.gen(function* () {
  const registry = (yield* portStep(() => registryContext())).query;
  return assertWorkshopBrowserJsonSize(
    consumerPackagePageCodec.encode(registry.getConsumerPackagePage(packageId)),
  );
})));

/** The cover both the package page and its release pages show, which their projections do not carry. */
export const loadPublicPackageCover = cache((packageId: string) => runPromise(
  portStep(() => registryContext()).pipe(Effect.map(({ query }) => query.getPackageCover(packageId))),
));

export const loadExactPublicPackageRelease = cache((
  packageId: string,
  version: string,
) => runPromise(Effect.gen(function* () {
  const registry = (yield* portStep(() => registryContext())).query;
  return assertWorkshopBrowserJsonSize(
    consumerExactReleasePageCodec.encode(
      registry.getConsumerExactReleasePage(packageId, version),
    ),
  );
})));

export const loadPublicPublisher = cache((
  publisherId: string,
  cursor: string | null,
) => runPromise(Effect.gen(function* () {
  const registry = (yield* portStep(() => registryContext())).query;
  return assertWorkshopBrowserJsonSize(
    consumerPublisherPageCodec.encode((yield* portStep(() => registry.getConsumerPublisherPage(
      publisherId,
      publisherPackageListQueryCodec.encode({ query: null, cursor, limit: DEFAULT_PACKAGE_LIST_PAGE_SIZE }),
    )))),
  );
})));
