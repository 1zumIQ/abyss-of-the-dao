import 'server-only';

import {
  workshopExactReleasePagePath,
  workshopPackagePagePath,
} from '@daoyuan/domain/entry-index';
import type { RegistryIndex, RegistryPackageV3 } from '@daoyuan/domain/registry/snapshot';
import { publisherIdFromModPackageId } from '@daoyuan/domain/mod-content';
import type {
  RegistryConsumerCacheInvalidation,
  RegistryConsumerCacheRefreshTarget,
} from '@daoyuan/registry/domain/consumer-cache-invalidation';
import type { RegistryPublicCacheScope } from '@daoyuan/registry/domain/public-cache-policy';
import { workshopPublisherPagePath } from '@daoyuan/registry/domain/routes';
import type { RegistrySnapshotPublicationSourceReadData } from '@daoyuan/registry/domain/snapshot-publication';
import type {
  RegistryPublicationEnvironment,
  RegistryPublicationPersistence,
  RegistryPublicationRequestRead,
} from './persistence';
import type { WorkshopPublicationTransactionRunner } from '@daoyuan/publication/server/persistence';
import { releaseRequestIdempotencyKey } from './release-projection';

export interface WorkshopRegistryConsumerCacheInvalidationService {
  resolveConsumerCacheInvalidation(
    target: RegistryConsumerCacheRefreshTarget,
  ): Promise<RegistryConsumerCacheInvalidation>;
}

function packagePublisherId(packageId: string): string | null {
  return packageId.startsWith('mod:')
    ? publisherIdFromModPackageId(packageId)
    : null;
}

/** Projects only mutable read dependencies; it does not purge or create another cache. */
function planInvalidation(
  sources: readonly RegistrySnapshotPublicationSourceReadData[],
  index: RegistryIndex | null,
): RegistryConsumerCacheInvalidation {
  const pagePaths = new Set<string>();
  const apiScopes = new Map<string, RegistryPublicCacheScope>();
  const addScope = (scope: RegistryPublicCacheScope) => {
    apiScopes.set(JSON.stringify(scope), scope);
  };
  const addPublisherPage = (publisherId: string | null) => {
    if (publisherId !== null) pagePaths.add(workshopPublisherPagePath(publisherId));
  };
  const addPackagePages = (pkg: RegistryPackageV3) => {
    pagePaths.add(workshopPackagePagePath(pkg.packageId));
    for (const release of pkg.releases) {
      pagePaths.add(workshopExactReleasePagePath(pkg.packageId, release.version));
    }
  };
  const addPublisherFamily = (publisherId: string) => {
    addPublisherPage(publisherId);
    for (const pkg of index!.packages) {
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

  for (const source of sources) {
    if (source.kind === 'snapshot_renewal') continue;
    if (source.kind === 'card_manifests_changed') {
      addScope({ kind: 'targets' });
      continue;
    }
    // A lost/retired Index cannot safely enumerate historical pages for recovery.
    if (index === null) return { kind: 'all' };
    switch (source.kind) {
      case 'release_published': {
        const packageId = source.package.packageId;
        const publisherId = packagePublisherId(packageId);
        addCollections();
        addPackageSelection(packageId);
        addPackagePages(source.targetPackage);
        const current = index.packages.find(pkg => pkg.packageId === packageId);
        if (current !== undefined) addPackagePages(current);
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
        addPublisherFamily(source.publisherId);
        addPublisherReads(source.publisherId, true);
        break;
      case 'package_withdrawn':
      case 'package_restored': {
        const packageId = source.package.packageId;
        const publisherId = packagePublisherId(packageId);
        addCollections();
        addScope({ kind: 'package', packageId });
        addPackagePages(source.package);
        const current = index.packages.find(pkg => pkg.packageId === packageId);
        if (current !== undefined) addPackagePages(current);
        addPublisherPage(publisherId);
        addPublisherReads(publisherId, true);
        break;
      }
      case 'release_yanked':
      case 'release_restored': {
        const current = index.packages.find(pkg => pkg.packageId === source.packageId);
        if (current === undefined) return { kind: 'all' };
        addCollections();
        addPackageSelection(source.packageId);
        addScope({
          kind: 'release-availability',
          packageId: source.packageId,
          version: source.version,
        });
        addPackagePages(current);
        const publisherId = packagePublisherId(source.packageId);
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
  registryPersistence: Pick<RegistryPublicationPersistence<Transaction>, 'readRequest' | 'readRequestByIdempotencyKey'>;
  runTransaction: WorkshopPublicationTransactionRunner<Transaction>;
  readCurrentIndex: () => Promise<RegistryIndex | null>;
}>;

export function createRegistryConsumerCacheInvalidationService<Transaction>(
  options: InvalidationServiceOptions<Transaction>,
): WorkshopRegistryConsumerCacheInvalidationService {
  return {
    async resolveConsumerCacheInvalidation(target) {
      const requests = await options.runTransaction(async (transaction) => {
        if (target.kind === 'publication') {
          return [await options.registryPersistence.readRequestByIdempotencyKey(transaction, {
            environment: options.environment,
            idempotencyKey: releaseRequestIdempotencyKey(target),
          })];
        }
        // One transaction owns one database client; read its requests in order.
        const reads: Array<RegistryPublicationRequestRead | null> = [];
        for (const requestId of new Set(target.requestIds)) {
          reads.push(await options.registryPersistence.readRequest(transaction, requestId));
        }
        return reads;
      });
      const completed: RegistryPublicationRequestRead[] = [];
      for (const request of requests) {
        if (
          request === null
          || request.status !== 'succeeded'
          || request.environment !== options.environment
          || request.trustDomain !== options.trustDomain
          || (target.kind === 'publication'
            && (request.kind !== 'release_published'
              || request.releasePublicationId !== target.releasePublicationId))
        ) return { kind: 'all' };
        completed.push(request);
      }
      const sources = completed.map(request => request.source);
      const needsPages = sources.some(({ kind }) => (
        kind !== 'snapshot_renewal' && kind !== 'card_manifests_changed'
      ));
      return planInvalidation(sources, needsPages ? await options.readCurrentIndex() : null);
    },
  };
}
