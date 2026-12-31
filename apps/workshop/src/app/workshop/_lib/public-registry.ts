import 'server-only';

import { cache } from 'react';
import { unstable_noStore as noStore } from 'next/cache';

import { reportWorkshopFailure } from '@daoyuan/workshop-observability/server/reporter';

import {
  WorkshopRegistryError,
} from '@daoyuan/registry/domain/errors';
import {
  consumerDirectoryPageCodec,
  consumerExactReleasePageCodec,
  consumerPackagePageCodec,
  consumerPublisherPageCodec,
  type ConsumerExactReleaseV1,
} from '@daoyuan/registry/domain/public-index-query';
import {
  packageListQueryCodec,
  publisherPackageListQueryCodec,
  DEFAULT_PACKAGE_LIST_PAGE_SIZE,
  type PackageListQueryScopeV1,
} from '@daoyuan/registry/domain/contracts';
import {
  loadWorkshopMaterializedRegistryContext,
  getWorkshopPublicRegistryReader,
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

/** Only the page needs a body. Metadata, share lookups and empty packages stay Index-only. */
export const loadPublicReleaseContent = Effect.fn('workshop.page.release-content')(function* (
  release: Pick<ConsumerExactReleaseV1, 'packageId' | 'version'>,
) {
  requireWorkshopZone();
  return yield* portStep(() => getWorkshopPublicRegistryReader().getReleaseBrowse(release, { kind: 'overview' })).pipe(
    Effect.flatMap((overview) => Effect.try({
      try: () => {
        if (!overview) throw new Error('The page release is absent from its Registry snapshot');
        return assertWorkshopBrowserJsonSize(overview);
      },
      catch: (cause) => cause,
    })),
    Effect.catch((error) => Effect.sync(() => {
      // Keep the verified Index page usable and let the pinned client retry.
      // This incomplete render must not become a year-long ISR response.
      noStore();
      reportWorkshopFailure(error, { boundary: 'next-request', subsystem: 'registry', operation: 'read_release_content' });
      return null;
    })),
  );
});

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
