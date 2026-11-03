import { describe, expect, it, vi } from 'vitest';

import { workshopExactReleasePagePath, workshopPackagePagePath } from '@daoyuan/domain/entry-index';
import {
  projectRegistryWithdrawnPackageV1,
  type RegistryAvailablePackageV5,
  type RegistryIndex,
} from '@daoyuan/domain/registry/snapshot';
import { DYMOD_ARTIFACT_MEDIA_TYPE } from '@daoyuan/domain/dymod/media-types';
import type { RegistryConsumerCacheRefreshTarget } from '@daoyuan/registry/domain/consumer-cache-invalidation';
import { workshopPublisherPagePath } from '@daoyuan/registry/domain/routes';
import type { RegistrySnapshotPublicationSourceReadData } from '@daoyuan/registry/domain/snapshot-publication';
import type { RegistryPublicationRequestRead } from './persistence';
import { createRegistryConsumerCacheInvalidationService } from './consumer-cache-invalidation';

const PUBLISHER = `pub_v1_${'a'.repeat(32)}`;
const OTHER_PUBLISHER = `pub_v1_${'b'.repeat(32)}`;
const PUBLICATION = '018f0000-0000-7000-8000-000000000001';
const ATTEMPT = '018f0000-0000-7000-8000-000000000002';
const REQUEST = '018f0000-0000-7000-8000-000000000003';
const RECORD = '018f0000-0000-7000-8000-000000000004';
const RELEASE = '018f0000-0000-7000-8000-000000000005';
const SECOND_REQUEST = '018f0000-0000-7000-8000-000000000006';
const CHANGED_AT = '2026-10-26T18:00:00.000Z';

function modPackage(slug: string, publisherId = PUBLISHER): RegistryAvailablePackageV5 {
  return {
    packageId: `mod:${publisherId}.${slug}`,
    type: 'mod',
    availability: 'available',
    publisher: { publisherId, currentDisplayName: publisherId, currentAvatarUrl: null },
    releases: ['1.1.0', '1.0.0'].map(version => ({
      version,
      availability: 'available',
      displayName: slug,
      summary: 'Cache invalidation fixture',
      tags: ['story'],
      publishedAt: CHANGED_AT,
      contentVersion: 1,
      counts: {
        dependencies: 0, conflicts: 0, worldbookEntries: 0, characterEntries: 0,
        regexEntries: 0, scriptEntries: 0, styles: 0, assets: 0, openingPresets: 0,
      },
      dependencies: {},
      conflicts: {},
      releaseDocument: {
        pathname: `packages/${RECORD}/releases/${version}/release-document.json`,
        sha256: 'a'.repeat(64), byteLength: 1024, mediaType: 'application/json',
      },
      artifact: { sha256: 'b'.repeat(64), byteLength: 2048, mediaType: DYMOD_ARTIFACT_MEDIA_TYPE },
      thumbnail: null,
    })),
  };
}

const own = modPackage('changed');
const sibling = modPackage('sibling');
const withdrawnSibling = projectRegistryWithdrawnPackageV1(modPackage('withdrawn_sibling'));
const unrelated = modPackage('unrelated', OTHER_PUBLISHER);
const index: RegistryIndex = {
  schemaVersion: 5,
  packages: [own, sibling, withdrawnSibling, unrelated],
  cardManifests: [],
  openingDirectory: null,
};

function publication(): RegistrySnapshotPublicationSourceReadData {
  return {
    kind: 'release_published',
    releasePublicationId: PUBLICATION,
    plannedReleaseId: RELEASE,
    package: {
      packageRecordId: RECORD, packageId: own.packageId, type: 'mod', publisher: own.publisher!,
    },
    release: own.releases[0]!,
    targetPackage: own,
    publisherAuthority: {
      type: 'mod',
      publisher: { publisherId: PUBLISHER, publicProjectionRevision: 1, publicProjectionChangedAt: CHANGED_AT },
    },
  };
}

function request(
  source: RegistrySnapshotPublicationSourceReadData,
  requestId = REQUEST,
): RegistryPublicationRequestRead {
  return {
    requestId,
    environment: 'production', trustDomain: 'production', kind: source.kind,
    idempotencyKey: `release:${PUBLICATION}:attempt:${ATTEMPT}`,
    packageRecordId: RECORD, releaseId: null, releasePublicationId: PUBLICATION,
    plannedReleaseId: RELEASE, sourceAvailabilityRevision: 0, sourceChangedAt: CHANGED_AT,
    sourceEnvelope: { schemaVersion: 3, data: source }, source, sourceHash: 'a'.repeat(64),
    queueOrdinal: '1', status: 'succeeded', allocatedGeneration: '7', attemptCount: 1,
    claimToken: null, claimedBy: null, leaseExpiresAt: null, failure: null,
    completedAt: CHANGED_AT, createdAt: CHANGED_AT, updatedAt: CHANGED_AT,
  };
}

function service(
  requests: readonly RegistryPublicationRequestRead[],
  current: RegistryIndex | null = index,
) {
  const readCurrentIndex = vi.fn(async () => current);
  let reading = false;
  const resolve = createRegistryConsumerCacheInvalidationService({
    environment: 'production', trustDomain: 'production',
    runTransaction: async execute => execute(undefined),
    registryPersistence: {
      // Like one pg transaction client, reject a query issued while another is in flight.
      readRequest: async (_transaction, requestId) => {
        if (reading) throw new Error('Overlapping transaction query');
        reading = true;
        await Promise.resolve();
        reading = false;
        return requests.find(row => row.requestId === requestId) ?? null;
      },
      readRequestByIdempotencyKey: async (_transaction, input) => requests.find(row => (
        row.environment === input.environment && row.idempotencyKey === input.idempotencyKey
      )) ?? null,
    },
    readCurrentIndex,
  });
  return { ...resolve, readCurrentIndex };
}

const target: RegistryConsumerCacheRefreshTarget = { kind: 'requests', requestIds: [REQUEST] };

describe('Registry consumer cache invalidation dependencies', () => {
  it('refreshes new-release pages and publisher convergence without evicting unrelated or historical API content', async () => {
    const plan = await service([request(publication())]).resolveConsumerCacheInvalidation(target);
    expect(plan.kind).toBe('scoped');
    if (plan.kind !== 'scoped') throw new Error('Expected scoped publication invalidation');
    expect(plan.pagePaths).toEqual([
      '/workshop',
      ...[own, sibling, withdrawnSibling].flatMap(pkg => [
        workshopPackagePagePath(pkg.packageId),
        ...pkg.releases.map(release => workshopExactReleasePagePath(pkg.packageId, release.version)),
      ]),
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
  });

  it('resolves a terminal publication using its persisted publication and attempt identity', async () => {
    const resolver = service([request(publication())]);
    expect(await resolver.resolveConsumerCacheInvalidation({
      kind: 'publication', releasePublicationId: PUBLICATION, attemptId: ATTEMPT,
    })).toEqual(await resolver.resolveConsumerCacheInvalidation(target));
    expect(await resolver.resolveConsumerCacheInvalidation({
      kind: 'publication', releasePublicationId: PUBLICATION, attemptId: SECOND_REQUEST,
    })).toEqual({ kind: 'all' });
  });

  it('refreshes publisher presentation without changing history, opening, or exact-release APIs', async () => {
    const plan = await service([request({
      kind: 'publisher_profile_changed', publisherId: PUBLISHER, publisher: own.publisher!,
      publicProjectionRevision: 1, publicProjectionChangedAt: CHANGED_AT,
    })]).resolveConsumerCacheInvalidation(target);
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
      const common = { packageRecordId: RECORD, availabilityRevision: 1, availabilityUpdatedAt: CHANGED_AT };
      const source: RegistrySnapshotPublicationSourceReadData = kind === 'package_withdrawn'
        ? { kind, ...common, package: projectRegistryWithdrawnPackageV1(own) }
        : { kind, ...common, availabilityRevision: 2, package: own };
      const plan = await service([request(source)]).resolveConsumerCacheInvalidation(target);
      if (plan.kind !== 'scoped') throw new Error('Expected scoped package invalidation');
      expect(plan.apiScopes).toContainEqual({ kind: 'package', packageId: own.packageId });
      expect(plan.pagePaths).toContain(workshopExactReleasePagePath(own.packageId, '1.0.0'));
      expect(plan.pagePaths).toContain(workshopPublisherPagePath(PUBLISHER));
      expect(plan.pagePaths).not.toContain(workshopPackagePagePath(unrelated.packageId));
    },
  );

  it.each(['release_yanked', 'release_restored'] as const)(
    'refreshes exact release authority without evicting immutable partitions for %s', async kind => {
      const common = {
        packageId: own.packageId, version: '1.0.0', releaseId: RELEASE,
        availabilityRevision: 1, availabilityUpdatedAt: CHANGED_AT,
      };
      const source: RegistrySnapshotPublicationSourceReadData = kind === 'release_yanked'
        ? { kind, ...common }
        : { kind, ...common, availabilityRevision: 2, artifactPathname: `packages/${RECORD}/releases/1.0.0/package.dymod` };
      const plan = await service([request(source)]).resolveConsumerCacheInvalidation(target);
      if (plan.kind !== 'scoped') throw new Error('Expected scoped release invalidation');
      expect(plan.apiScopes).toContainEqual({ kind: 'release-availability', packageId: own.packageId, version: '1.0.0' });
      expect(plan.apiScopes.some(scope => scope.kind === 'package' || scope.kind === 'publisher-profile')).toBe(false);
      expect(plan.pagePaths).toContain(workshopExactReleasePagePath(own.packageId, '1.1.0'));
      expect(plan.pagePaths).not.toContain(workshopPackagePagePath(sibling.packageId));
    },
  );

  it('invalidates only targets for CardManifest changes and nothing for descriptor renewal', async () => {
    const cards = service([request({ kind: 'card_manifests_changed', cardManifests: [] })], null);
    expect(await cards.resolveConsumerCacheInvalidation(target)).toEqual({
      kind: 'scoped', pagePaths: [], apiScopes: [{ kind: 'targets' }],
    });
    expect(cards.readCurrentIndex).not.toHaveBeenCalled();
    const renewal = service([request({ kind: 'snapshot_renewal', indexIdentity: { sha256: 'a'.repeat(64), byteLength: 100 } })], null);
    expect(await renewal.resolveConsumerCacheInvalidation(target)).toEqual({ kind: 'none' });
    expect(renewal.readCurrentIndex).not.toHaveBeenCalled();
  });

  it('unions completed mutation identities and deduplicates shared page and API dependencies', async () => {
    const profile = request({
      kind: 'publisher_profile_changed', publisherId: OTHER_PUBLISHER,
      publisher: unrelated.publisher!, publicProjectionRevision: 1, publicProjectionChangedAt: CHANGED_AT,
    }, SECOND_REQUEST);
    const resolver = service([request(publication()), profile]);
    const plan = await resolver.resolveConsumerCacheInvalidation({ kind: 'requests', requestIds: [REQUEST, SECOND_REQUEST, REQUEST] });
    if (plan.kind !== 'scoped') throw new Error('Expected merged invalidation');
    expect(plan.pagePaths).toContain(workshopPackagePagePath(unrelated.packageId));
    expect(plan.apiScopes.filter(scope => scope.kind === 'directory')).toHaveLength(1);
    expect(plan.pagePaths.filter(path => path === '/workshop')).toHaveLength(1);
  });

  it('keeps full recovery fallback when a durable request or historical page set cannot be recovered', async () => {
    expect(await service([]).resolveConsumerCacheInvalidation(target)).toEqual({ kind: 'all' });
    expect(await service([{ ...request(publication()), status: 'running' }]).resolveConsumerCacheInvalidation(target)).toEqual({ kind: 'all' });
    expect(await service([{ ...request(publication()), environment: 'preview' }]).resolveConsumerCacheInvalidation(target)).toEqual({ kind: 'all' });
    expect(await service([request(publication())], null).resolveConsumerCacheInvalidation(target)).toEqual({ kind: 'all' });
  });

  it('propagates storage and verification failures to the refresh caller', async () => {
    const failure = new Error('Index read failed');
    const resolver = service([request(publication())]);
    resolver.readCurrentIndex.mockRejectedValueOnce(failure);
    await expect(resolver.resolveConsumerCacheInvalidation(target)).rejects.toBe(failure);
  });
});
