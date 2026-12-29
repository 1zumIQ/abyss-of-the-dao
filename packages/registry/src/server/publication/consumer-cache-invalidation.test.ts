import { describe, expect, it, vi } from 'vitest';

vi.mock('@daoyuan/workshop-observability/server/reporter', () => ({ reportWorkshopFailure: vi.fn() }));

import { workshopExactReleasePagePath, workshopPackagePagePath } from '@daoyuan/content/workshop-identity';
import type { RegistryConsumerCacheRefreshTarget } from '@daoyuan/registry/domain/consumer-cache-invalidation';
import { workshopPublisherPagePath } from '@daoyuan/registry/domain/routes';
import { reportWorkshopFailure } from '@daoyuan/workshop-observability/server/reporter';
import {
  RegistryPublicationPersistenceError,
  type RegistryConsumerCachePackageRead,
  type RegistryConsumerCacheRequestRead,
  type RegistryPublicationPersistence,
} from './persistence';
import { createRegistryConsumerCacheInvalidationService } from './consumer-cache-invalidation';

const PUBLISHER = `pub_v1_${'a'.repeat(32)}`;
const OTHER_PUBLISHER = `pub_v1_${'b'.repeat(32)}`;
const REQUEST = '018f0000-0000-7000-8000-000000000003';
const SECOND_REQUEST = '018f0000-0000-7000-8000-000000000006';

/** A package row as PostgreSQL holds it: its identity, release versions and publication state. */
type PackageFact = RegistryConsumerCachePackageRead & Readonly<{
  publisherId: string | null;
  firstPublished: boolean;
}>;

function modPackage(
  slug: string,
  packageRecordId: string,
  publisherId = PUBLISHER,
  firstPublished = true,
): PackageFact {
  return {
    packageRecordId,
    packageId: `mod:${publisherId}.${slug}`,
    versions: firstPublished ? ['1.1.0', '1.0.0'] : [],
    publisherId,
    firstPublished,
  };
}

const own = modPackage('changed', '018f0000-0000-7000-8000-000000000004');
const sibling = modPackage('sibling', '018f0000-0000-7000-8000-000000000007');
// Withdrawal keeps the package row and its releases, so its pages stay in the publisher family.
const withdrawnSibling = modPackage('withdrawn_sibling', '018f0000-0000-7000-8000-000000000008');
const unrelated = modPackage('unrelated', '018f0000-0000-7000-8000-000000000009', OTHER_PUBLISHER);
const draft = modPackage('draft', '018f0000-0000-7000-8000-00000000000a', PUBLISHER, false);
const dlc: PackageFact = {
  packageRecordId: '018f0000-0000-7000-8000-00000000000b',
  packageId: 'dlc:daoyuan.expansion',
  versions: ['1.0.0'],
  publisherId: null,
  firstPublished: true,
};
const packageFacts = [own, sibling, withdrawnSibling, unrelated, draft, dlc];

const succeeded = {
  environment: 'production', trustDomain: 'production', status: 'succeeded',
  openingDirectoryChanged: true, publisherProjectionChanged: true,
} as const;

function published(
  pkg: PackageFact = own,
  requestId = REQUEST,
  openingDirectoryChanged = true,
  publisherProjectionChanged = true,
): RegistryConsumerCacheRequestRead {
  return {
    requestId, ...succeeded, openingDirectoryChanged, publisherProjectionChanged, kind: 'release_published',
    packageRecordId: pkg.packageRecordId, packageId: pkg.packageId,
  };
}

function profileChanged(publisherId: string, requestId = REQUEST, publisherProjectionChanged = true): RegistryConsumerCacheRequestRead {
  return { requestId, ...succeeded, publisherProjectionChanged, kind: 'publisher_profile_changed', publisherId };
}

function packageVisibility(kind: 'package_withdrawn' | 'package_restored'): RegistryConsumerCacheRequestRead {
  return { requestId: REQUEST, ...succeeded, kind, packageRecordId: own.packageRecordId, packageId: own.packageId };
}

function releaseAvailability(kind: 'release_yanked' | 'release_restored'): RegistryConsumerCacheRequestRead {
  return {
    requestId: REQUEST, ...succeeded, kind,
    packageRecordId: own.packageRecordId, packageId: own.packageId, version: '1.0.0',
  };
}

function service(
  requests: readonly RegistryConsumerCacheRequestRead[],
  options: Readonly<{
    facts?: readonly PackageFact[];
    packageReadFailure?: Error;
    /** A failure of the transaction itself, such as a lost connection, which persistence never wraps. */
    transactionFailure?: Error;
    /** Whether the runner throws that failure before it returns a Promise instead of rejecting. */
    transactionThrows?: boolean;
  }> = {},
) {
  const facts = options.facts ?? packageFacts;
  let reading = false;
  let packageReads = 0;
  // Like one pg transaction client, reject a query issued while another is in flight.
  async function query<Value>(read: () => Value): Promise<Value> {
    if (reading) throw new Error('Overlapping transaction query');
    reading = true;
    await Promise.resolve();
    reading = false;
    return read();
  }
  const registryPersistence = {
    readConsumerCacheRequests: async (_transaction, requestIds) => query(() => (
      requests.filter(request => requestIds.includes(request.requestId))
    )),
    readConsumerCachePackages: async (_transaction, input) => {
      packageReads += 1;
      return query(() => {
        if (options.packageReadFailure !== undefined) throw options.packageReadFailure;
        // The documented filter: named records, or first-published MOD packages of named publishers.
        return facts.filter(pkg => (
          input.packageRecordIds.includes(pkg.packageRecordId)
          || (pkg.firstPublished && pkg.publisherId !== null && input.publisherIds.includes(pkg.publisherId))
        ));
      });
    },
  } satisfies Pick<RegistryPublicationPersistence<undefined>, 'readConsumerCacheRequests' | 'readConsumerCachePackages'>;
  const resolver = createRegistryConsumerCacheInvalidationService({
    environment: 'production', trustDomain: 'production',
    runTransaction: options.transactionThrows === true
      ? () => { throw options.transactionFailure; }
      : async (execute) => {
        if (options.transactionFailure !== undefined) throw options.transactionFailure;
        return execute(undefined);
      },
    registryPersistence,
  });
  return { ...resolver, packageReads: () => packageReads };
}

function familyPages(...packages: readonly PackageFact[]): string[] {
  return packages.flatMap(pkg => [
    workshopPackagePagePath(pkg.packageId),
    ...pkg.versions.map(version => workshopExactReleasePagePath(pkg.packageId, version)),
  ]);
}

const target: RegistryConsumerCacheRefreshTarget = { kind: 'requests', requestIds: [REQUEST] };

describe('Registry consumer cache invalidation dependencies', () => {
  it('refreshes new-release pages and publisher convergence without evicting unrelated or historical API content', async () => {
    const plan = await service([published()]).resolveConsumerCacheInvalidation(target);
    if (plan.kind !== 'scoped') throw new Error('Expected scoped publication invalidation');
    expect(plan.pagePaths).toEqual([
      '/workshop',
      ...familyPages(own, sibling, withdrawnSibling),
      workshopPublisherPagePath(PUBLISHER),
    ].sort());
    expect(plan.apiScopes).toEqual(expect.arrayContaining([
      { kind: 'directory' }, { kind: 'targets' }, { kind: 'opening-directory' },
      { kind: 'package-summary', packageId: own.packageId },
      { kind: 'package-history', packageId: own.packageId },
      { kind: 'publisher-profile', publisherId: PUBLISHER },
      { kind: 'publisher-packages', publisherId: PUBLISHER },
    ]));
    expect(plan.apiScopes.some(scope => scope.kind === 'package' || scope.kind === 'release-availability')).toBe(false);
    expect(plan.pagePaths).not.toContain(workshopPackagePagePath(unrelated.packageId));
    expect(plan.pagePaths).not.toContain(workshopPackagePagePath(draft.packageId));
  });

  it('keeps the opening directory API when every publication pinned the directory it succeeded', async () => {
    const unchanged = await service([published(own, REQUEST, false)]).resolveConsumerCacheInvalidation(target);
    if (unchanged.kind !== 'scoped') throw new Error('Expected scoped publication invalidation');
    expect(unchanged.apiScopes).toEqual(expect.arrayContaining([{ kind: 'directory' }, { kind: 'targets' }]));
    expect(unchanged.apiScopes).not.toContainEqual({ kind: 'opening-directory' });

    // One changed directory in a batch reaches the shared response.
    const batch = await service([published(own, REQUEST, false), published(sibling, SECOND_REQUEST, true)])
      .resolveConsumerCacheInvalidation({ kind: 'requests', requestIds: [REQUEST, SECOND_REQUEST] });
    if (batch.kind !== 'scoped') throw new Error('Expected scoped batch invalidation');
    expect(batch.apiScopes).toContainEqual({ kind: 'opening-directory' });
  });

  it('keeps sibling pages and package APIs warm when a release leaves the publisher unchanged', async () => {
    const resolver = service([published(own, REQUEST, true, false)]);
    const plan = await resolver.resolveConsumerCacheInvalidation(target);
    if (plan.kind !== 'scoped') throw new Error('Expected scoped publication invalidation');
    // The changed package keeps its historical pages; the publisher aggregate still refreshes.
    expect(plan.pagePaths).toEqual(['/workshop', ...familyPages(own), workshopPublisherPagePath(PUBLISHER)].sort());
    expect(plan.apiScopes).not.toContainEqual({ kind: 'publisher-profile', publisherId: PUBLISHER });
    expect(plan.apiScopes).toEqual(expect.arrayContaining([
      { kind: 'directory' }, { kind: 'targets' },
      { kind: 'package-summary', packageId: own.packageId },
      { kind: 'package-history', packageId: own.packageId },
      { kind: 'publisher-packages', publisherId: PUBLISHER },
    ]));
    expect(resolver.packageReads()).toBe(1);

    // A profile change that projected nothing new refreshes only the publisher's own reads.
    const profile = await service([profileChanged(PUBLISHER, REQUEST, false)]).resolveConsumerCacheInvalidation(target);
    if (profile.kind !== 'scoped') throw new Error('Expected scoped profile invalidation');
    expect(profile.pagePaths).toEqual(['/workshop', workshopPublisherPagePath(PUBLISHER)].sort());
  });

  it('refreshes the publisher family when any publication in a batch converged a name or avatar', async () => {
    const plan = await service([published(own, REQUEST, true, false), published(sibling, SECOND_REQUEST, true, true)])
      .resolveConsumerCacheInvalidation({ kind: 'requests', requestIds: [REQUEST, SECOND_REQUEST] });
    if (plan.kind !== 'scoped') throw new Error('Expected scoped batch invalidation');
    expect(plan.apiScopes).toContainEqual({ kind: 'publisher-profile', publisherId: PUBLISHER });
    expect(plan.pagePaths).toEqual([
      '/workshop',
      ...familyPages(own, sibling, withdrawnSibling),
      workshopPublisherPagePath(PUBLISHER),
    ].sort());
  });

  it('refreshes a DLC publication without any publisher page or read', async () => {
    const plan = await service([published(dlc)]).resolveConsumerCacheInvalidation(target);
    if (plan.kind !== 'scoped') throw new Error('Expected scoped DLC invalidation');
    expect(plan.pagePaths).toEqual(['/workshop', ...familyPages(dlc)].sort());
    expect(plan.apiScopes.some(scope => (
      scope.kind === 'publisher-profile' || scope.kind === 'publisher-packages'
    ))).toBe(false);
  });

  it('refreshes publisher presentation without changing history, opening, or exact-release APIs', async () => {
    const plan = await service([profileChanged(PUBLISHER)]).resolveConsumerCacheInvalidation(target);
    if (plan.kind !== 'scoped') throw new Error('Expected scoped publisher invalidation');
    expect(plan.apiScopes).toEqual([
      { kind: 'directory' }, { kind: 'targets' },
      { kind: 'publisher-profile', publisherId: PUBLISHER },
      { kind: 'publisher-packages', publisherId: PUBLISHER },
    ]);
    expect(plan.pagePaths).toContain(workshopExactReleasePagePath(sibling.packageId, '1.0.0'));
    expect(plan.pagePaths).not.toContain(workshopPublisherPagePath(OTHER_PUBLISHER));
  });

  it.each(['package_withdrawn', 'package_restored'] as const)(
    'uses the package visibility boundary for %s', async kind => {
      const plan = await service([packageVisibility(kind)]).resolveConsumerCacheInvalidation(target);
      if (plan.kind !== 'scoped') throw new Error('Expected scoped package invalidation');
      expect(plan.apiScopes).toContainEqual({ kind: 'package', packageId: own.packageId });
      expect(plan.pagePaths).toContain(workshopExactReleasePagePath(own.packageId, '1.0.0'));
      expect(plan.pagePaths).toContain(workshopPublisherPagePath(PUBLISHER));
      expect(plan.pagePaths).not.toContain(workshopPackagePagePath(sibling.packageId));
    },
  );

  it.each(['release_yanked', 'release_restored'] as const)(
    'refreshes exact release authority without evicting immutable partitions for %s', async kind => {
      const plan = await service([releaseAvailability(kind)]).resolveConsumerCacheInvalidation(target);
      if (plan.kind !== 'scoped') throw new Error('Expected scoped release invalidation');
      expect(plan.apiScopes).toContainEqual({ kind: 'release-availability', packageId: own.packageId, version: '1.0.0' });
      expect(plan.apiScopes.some(scope => scope.kind === 'package' || scope.kind === 'publisher-profile')).toBe(false);
      expect(plan.pagePaths).toContain(workshopExactReleasePagePath(own.packageId, '1.1.0'));
      expect(plan.pagePaths).not.toContain(workshopPackagePagePath(sibling.packageId));
    },
  );

  it('invalidates only targets for CardManifest changes without reading packages', async () => {
    const cards = service([{ requestId: REQUEST, ...succeeded, kind: 'card_manifests_changed' }]);
    expect(await cards.resolveConsumerCacheInvalidation(target)).toEqual({
      kind: 'scoped', pagePaths: [], apiScopes: [{ kind: 'targets' }],
    });
    expect(cards.packageReads()).toBe(0);
  });

  it('invalidates nothing for descriptor renewal without reading packages', async () => {
    const renewal = service([{ requestId: REQUEST, ...succeeded, kind: 'snapshot_renewal' }]);
    expect(await renewal.resolveConsumerCacheInvalidation(target)).toEqual({ kind: 'none' });
    expect(renewal.packageReads()).toBe(0);
  });

  it('unions completed mutation identities and deduplicates shared page and API dependencies', async () => {
    const resolver = service([published(), profileChanged(OTHER_PUBLISHER, SECOND_REQUEST)]);
    const plan = await resolver.resolveConsumerCacheInvalidation({
      kind: 'requests', requestIds: [REQUEST, SECOND_REQUEST, REQUEST],
    });
    if (plan.kind !== 'scoped') throw new Error('Expected merged invalidation');
    expect(plan.pagePaths).toContain(workshopPackagePagePath(unrelated.packageId));
    expect(plan.pagePaths).toContain(workshopPackagePagePath(sibling.packageId));
    expect(plan.apiScopes.filter(scope => scope.kind === 'directory')).toHaveLength(1);
    expect(plan.pagePaths.filter(path => path === '/workshop')).toHaveLength(1);
    expect(resolver.packageReads()).toBe(1);
  });

  it.each([
    ['missing', []],
    ['running', [{ ...published(), status: 'running' }]],
    ['foreign-environment', [{ ...published(), environment: 'preview', trustDomain: 'preview' }]],
  ] as const)('keeps the full refresh for a %s request', async (_case, requests) => {
    expect(await service(requests).resolveConsumerCacheInvalidation(target)).toEqual({ kind: 'all' });
  });

  it.each([
    ['release_published', published()],
    ['package_withdrawn', packageVisibility('package_withdrawn')],
    ['release_yanked', releaseAvailability('release_yanked')],
  ] as const)('keeps the full refresh when the package of a %s request is missing', async (_kind, request) => {
    const facts = packageFacts.filter(pkg => pkg !== own);
    expect(await service([request], { facts }).resolveConsumerCacheInvalidation(target)).toEqual({ kind: 'all' });
  });

  const integrity = new RegistryPublicationPersistenceError('data_integrity', 'Stored Registry cache scope facts are invalid');
  it.each([
    { failing: 'a storage read', options: { packageReadFailure: integrity } },
    { failing: 'a rejected transaction', options: { transactionFailure: integrity } },
    { failing: 'a transaction runner that throws before it returns a Promise', options: { transactionFailure: integrity, transactionThrows: true } },
  ])('keeps the full refresh and warns when stored scope facts are invalid in $failing', async ({ options }) => {
    const resolver = service([published()], options);
    expect(await resolver.resolveConsumerCacheInvalidation(target)).toEqual({ kind: 'all' });
    expect(reportWorkshopFailure).toHaveBeenCalledExactlyOnceWith(integrity, expect.objectContaining({
      level: 'warning',
      operation: 'resolve_consumer_cache_scope',
      retryable: false,
    }));
  });

  const infrastructure = new RegistryPublicationPersistenceError(
    'infrastructure',
    'Registry publication persistence operation failed',
  );
  const connectionReset = new Error('connection reset');
  it.each([
    { failing: 'a storage read', failure: infrastructure, options: { packageReadFailure: infrastructure } },
    { failing: 'the transaction', failure: connectionReset, options: { transactionFailure: connectionReset } },
    {
      failing: 'a transaction runner that throws before it returns a Promise',
      failure: connectionReset,
      options: { transactionFailure: connectionReset, transactionThrows: true },
    },
  ])('propagates a failure of $failing to the refresh caller', async ({ failure, options }) => {
    const resolver = service([published()], options);
    await expect(resolver.resolveConsumerCacheInvalidation(target)).rejects.toBe(failure);
    expect(reportWorkshopFailure).not.toHaveBeenCalled();
  });
});
