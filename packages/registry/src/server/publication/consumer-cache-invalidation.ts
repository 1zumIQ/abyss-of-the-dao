import 'server-only';

import {
  workshopExactReleasePagePath,
  workshopPackagePagePath,
  workshopPackageTypeOf,
  workshopPublisherIdOf,
} from '@daoyuan/content/workshop-identity';
import type {
  RegistryConsumerCacheInvalidation,
  RegistryConsumerCacheRefreshTarget,
} from '@daoyuan/registry/domain/consumer-cache-invalidation';
import type { RegistryPublicCacheScope } from '@daoyuan/registry/domain/public-cache-policy';
import { workshopPublisherPagePath } from '@daoyuan/registry/domain/routes';
import { reportWorkshopFailure } from '@daoyuan/workshop-observability/server/reporter';
import {
  RegistryPublicationPersistenceError,
  type RegistryConsumerCachePackageRead,
  type RegistryConsumerCacheRequestRead,
  type RegistryPublicationEnvironment,
  type RegistryPublicationPersistence,
} from './persistence';
import type { WorkshopPublicationTransactionRunner } from '@daoyuan/publication/server/persistence';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort, portStep } from '@daoyuan/effect-kit/ports';

export interface WorkshopRegistryConsumerCacheInvalidationService {
  resolveConsumerCacheInvalidation(
    target: RegistryConsumerCacheRefreshTarget,
  ): Promise<RegistryConsumerCacheInvalidation>;
}

function packagePublisherId(packageId: string): string | null {
  return workshopPackageTypeOf(packageId) === 'mod'
    ? workshopPublisherIdOf(packageId)
    : null;
}

/** Projects only mutable read dependencies; it does not purge or create another cache. */
function planInvalidation(
  requests: readonly RegistryConsumerCacheRequestRead[],
  packages: readonly RegistryConsumerCachePackageRead[],
): RegistryConsumerCacheInvalidation {
  const byRecord = new Map(packages.map(pkg => [pkg.packageRecordId, pkg]));
  const pagePaths = new Set<string>();
  const apiScopes = new Map<string, RegistryPublicCacheScope>();
  const addScope = (scope: RegistryPublicCacheScope) => {
    apiScopes.set(JSON.stringify(scope), scope);
  };
  const addPublisherPage = (publisherId: string | null) => {
    if (publisherId !== null) pagePaths.add(workshopPublisherPagePath(publisherId));
  };
  const addPackagePages = (pkg: RegistryConsumerCachePackageRead) => {
    pagePaths.add(workshopPackagePagePath(pkg.packageId));
    for (const version of pkg.versions) {
      pagePaths.add(workshopExactReleasePagePath(pkg.packageId, version));
    }
  };
  // Sibling pages show only their own package and its publisher, so they
  // change only when the snapshot changed that publisher's name or avatar.
  const addPublisherFamily = (publisherId: string, request: RegistryConsumerCacheRequestRead) => {
    addPublisherPage(publisherId);
    if (!request.publisherProjectionChanged) return;
    for (const pkg of packages) {
      if (packagePublisherId(pkg.packageId) === publisherId) addPackagePages(pkg);
    }
  };
  const addCollections = (request: RegistryConsumerCacheRequestRead) => {
    pagePaths.add('/workshop');
    addScope({ kind: 'directory' });
    addScope({ kind: 'targets' });
    // Its response is exactly the directory's bytes.
    if (request.openingDirectoryChanged) addScope({ kind: 'opening-directory' });
  };
  const addPackageSelection = (packageId: string) => {
    addScope({ kind: 'package-summary', packageId });
    addScope({ kind: 'package-history', packageId });
  };
  const addPublisherReads = (publisherId: string | null, profile: boolean) => {
    if (publisherId === null) return;
    if (profile) addScope({ kind: 'publisher-profile', publisherId });
    addScope({ kind: 'publisher-packages', publisherId });
  };

  for (const request of requests) {
    switch (request.kind) {
      case 'snapshot_renewal':
        break;
      case 'card_manifests_changed':
        addScope({ kind: 'targets' });
        break;
      case 'release_published': {
        // Without its package rows the historical pages cannot be enumerated.
        const pkg = byRecord.get(request.packageRecordId);
        if (pkg === undefined) return { kind: 'all' };
        const publisherId = packagePublisherId(pkg.packageId);
        addCollections(request);
        addPackageSelection(pkg.packageId);
        addPackagePages(pkg);
        if (publisherId !== null) {
          // Publication also converges this publisher's frozen public projection.
          addPublisherFamily(publisherId, request);
          addPublisherReads(publisherId, request.publisherProjectionChanged);
        }
        break;
      }
      case 'publisher_profile_changed':
        pagePaths.add('/workshop');
        addScope({ kind: 'directory' });
        addScope({ kind: 'targets' });
        addPublisherFamily(request.publisherId, request);
        addPublisherReads(request.publisherId, true);
        break;
      case 'package_withdrawn':
      case 'package_restored': {
        const pkg = byRecord.get(request.packageRecordId);
        if (pkg === undefined) return { kind: 'all' };
        const publisherId = packagePublisherId(pkg.packageId);
        addCollections(request);
        addScope({ kind: 'package', packageId: pkg.packageId });
        addPackagePages(pkg);
        addPublisherPage(publisherId);
        addPublisherReads(publisherId, true);
        break;
      }
      case 'release_yanked':
      case 'release_restored': {
        const pkg = byRecord.get(request.packageRecordId);
        if (pkg === undefined) return { kind: 'all' };
        addCollections(request);
        addPackageSelection(pkg.packageId);
        addScope({
          kind: 'release-availability',
          packageId: pkg.packageId,
          version: request.version,
        });
        addPackagePages(pkg);
        const publisherId = packagePublisherId(pkg.packageId);
        addPublisherPage(publisherId);
        addPublisherReads(publisherId, false);
        break;
      }
    }
  }
  if (pagePaths.size === 0 && apiScopes.size === 0) return { kind: 'none' };
  return {
    kind: 'scoped',
    pagePaths: [...pagePaths].sort(),
    apiScopes: [...apiScopes.values()],
  };
}

type InvalidationServiceOptions<Transaction> = Readonly<{
  environment: RegistryPublicationEnvironment;
  trustDomain: RegistryPublicationEnvironment;
  registryPersistence: Pick<
    RegistryPublicationPersistence<Transaction>,
    'readConsumerCacheRequests' | 'readConsumerCachePackages'
  >;
  runTransaction: WorkshopPublicationTransactionRunner<Transaction>;
}>;

type ConsumerCacheInvalidation = Awaited<ReturnType<
  WorkshopRegistryConsumerCacheInvalidationService['resolveConsumerCacheInvalidation']
>>;

export function createRegistryConsumerCacheInvalidationService<Transaction>(
  options: InvalidationServiceOptions<Transaction>,
): WorkshopRegistryConsumerCacheInvalidationService {
  const { registryPersistence } = options;
  // One transaction owns one database client; its reads run in order.
  const resolve = Effect.fn('registry.publication.resolve-consumer-cache-scope')(function* (
    transaction: Transaction,
    target: Readonly<{ requestIds: readonly string[] }>,
  ): Effect.fn.Return<ConsumerCacheInvalidation, unknown> {
    const requestIds = [...new Set(target.requestIds)];
    const requests = yield* awaitPort(registryPersistence.readConsumerCacheRequests(transaction, requestIds));
    if (
      requests.length !== requestIds.length
      || requests.some(request => (
        request.status !== 'succeeded'
        || request.environment !== options.environment
        || request.trustDomain !== options.trustDomain
      ))
    ) return { kind: 'all' };
    const packageRecordIds: string[] = [];
    const publisherIds: string[] = [];
    for (const request of requests) {
      // Only a changed publisher projection reaches the sibling packages.
      const familyChanged = request.publisherProjectionChanged;
      if (request.kind === 'publisher_profile_changed' && familyChanged) publisherIds.push(request.publisherId);
      if (!('packageRecordId' in request)) continue;
      packageRecordIds.push(request.packageRecordId);
      const publisherId = packagePublisherId(request.packageId);
      if (request.kind === 'release_published' && familyChanged && publisherId !== null) publisherIds.push(publisherId);
    }
    const packages = packageRecordIds.length === 0 && publisherIds.length === 0
      ? []
      : yield* awaitPort(registryPersistence.readConsumerCachePackages(transaction, {
        environment: options.environment,
        packageRecordIds: [...new Set(packageRecordIds)],
        publisherIds: [...new Set(publisherIds)],
      }));
    return planInvalidation(requests, packages);
  });

  return {
    resolveConsumerCacheInvalidation: (target) => runPromise(portStep(
      () => options.runTransaction((transaction) => runPromise(resolve(transaction, target))),
    ).pipe(
      Effect.catchIf(
        (error) => error instanceof RegistryPublicationPersistenceError && error.code === 'data_integrity',
        // Stored scope facts that fail validation leave the scope unknown.
        (error) => Effect.sync((): ConsumerCacheInvalidation => {
          reportWorkshopFailure(error, {
            level: 'warning',
            boundary: 'maintenance',
            subsystem: 'registry',
            operation: 'resolve_consumer_cache_scope',
            retryable: false,
          });
          return { kind: 'all' };
        }),
      ),
    )),
  };
}
