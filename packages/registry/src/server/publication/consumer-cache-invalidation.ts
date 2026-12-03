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
  const addPublisherFamily = (publisherId: string) => {
    addPublisherPage(publisherId);
    for (const pkg of packages) {
      if (packagePublisherId(pkg.packageId) === publisherId) addPackagePages(pkg);
    }
  };
  const addCollections = () => {
    pagePaths.add('/workshop');
    addScope({ kind: 'directory' });
    addScope({ kind: 'targets' });
    addScope({ kind: 'opening-directory' });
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
        addCollections();
        addPackageSelection(pkg.packageId);
        addPackagePages(pkg);
        if (publisherId !== null) {
          // Publication also converges this publisher's frozen public projection.
          addPublisherFamily(publisherId);
          addPublisherReads(publisherId, true);
        }
        break;
      }
      case 'publisher_profile_changed':
        pagePaths.add('/workshop');
        addScope({ kind: 'directory' });
        addScope({ kind: 'targets' });
        addPublisherFamily(request.publisherId);
        addPublisherReads(request.publisherId, true);
        break;
      case 'package_withdrawn':
      case 'package_restored': {
        const pkg = byRecord.get(request.packageRecordId);
        if (pkg === undefined) return { kind: 'all' };
        const publisherId = packagePublisherId(pkg.packageId);
        addCollections();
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
        addCollections();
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

export function createRegistryConsumerCacheInvalidationService<Transaction>(
  options: InvalidationServiceOptions<Transaction>,
): WorkshopRegistryConsumerCacheInvalidationService {
  const { registryPersistence } = options;
  return {
    async resolveConsumerCacheInvalidation(target) {
      try {
        // One transaction owns one database client; its reads run in order.
        return await options.runTransaction(async (transaction) => {
          const requestIds = [...new Set(target.requestIds)];
          const requests = await registryPersistence.readConsumerCacheRequests(transaction, requestIds);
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
            if (request.kind === 'publisher_profile_changed') publisherIds.push(request.publisherId);
            if (!('packageRecordId' in request)) continue;
            packageRecordIds.push(request.packageRecordId);
            const publisherId = packagePublisherId(request.packageId);
            if (request.kind === 'release_published' && publisherId !== null) publisherIds.push(publisherId);
          }
          const packages = packageRecordIds.length === 0 && publisherIds.length === 0
            ? []
            : await registryPersistence.readConsumerCachePackages(transaction, {
              environment: options.environment,
              packageRecordIds: [...new Set(packageRecordIds)],
              publisherIds: [...new Set(publisherIds)],
            });
          return planInvalidation(requests, packages);
        });
      } catch (error) {
        if (!(error instanceof RegistryPublicationPersistenceError) || error.code !== 'data_integrity') {
          throw error;
        }
        // Stored scope facts that fail validation leave the scope unknown.
        reportWorkshopFailure(error, {
          level: 'warning',
          boundary: 'maintenance',
          subsystem: 'registry',
          operation: 'resolve_consumer_cache_scope',
          retryable: false,
        });
        return { kind: 'all' };
      }
    },
  };
}
