import 'server-only';

import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import { and, asc, eq, inArray } from 'drizzle-orm';
import semver from 'semver';
import { v7 as uuidV7 } from 'uuid';
import { z } from 'zod';

import { publisherIdSchema } from '@daoyuan/domain/mod-content/manifest';
import {
  workshopPackageTagsSchema,
} from '@daoyuan/domain/dymod/package-tags';
import {
  DYMOD_ARTIFACT_STORAGE_CONTENT_TYPE,
} from '@daoyuan/domain/dymod/media-types';
import {
  projectRegistryWithdrawnPackageV1,
  registryAvailablePackageReleaseSchemaV6,
  registryAvailablePackageSchemaV6,
  type RegistryAvailablePackageReleaseV6,
  type RegistryAvailablePackageV6,
} from '@daoyuan/domain/registry/snapshot';
import {
  registryReleasePublishedPackageSchemaV2,
  registrySnapshotPublicationSourceCodec,
  type RegistrySnapshotPublicationSourceReadData,
} from '@daoyuan/registry/domain/snapshot-publication';
import { canonicalJsonSha256 } from '@daoyuan/schema/canonical-json-identity';
import {
  WORKSHOP_PROFILE_ROW_LOCK,
  workshopPackageReleases,
  workshopPackages,
  workshopPublisherProfiles,
  workshopReleasePublicationObjects,
  workshopRegistryObjects,
  workshopRegistryPublicationRequests,
  workshopRegistrySnapshots,
} from '@daoyuan/database/workshop/schema';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';

import {
  createRegistryAvailabilityGovernanceProducer,
  type RegistryAvailabilityAuthorityPersistence,
  type RegistryAvailabilityGovernanceProducer,
  type RegistryPackageAvailabilityTarget,
  type RegistryPublisherProfileTarget,
  type RegistryReleaseAvailabilityTarget,
  type RegistryReleasePackageAuthorityBase,
} from './governance-producer';
import {
  RegistryPublicationPersistenceError,
  type RegistryPublicationEnvironment,
  type RegistryPublicationPersistence,
} from './persistence';
import { awaitPort, promiseFunction } from '@daoyuan/effect-kit/ports';

const uuidV7Schema = z.uuidv7();

type ReleaseRow = Readonly<{
  releaseId: string;
  releasePublicationId: string;
  packageRecordId: string;
  packageId: string;
  version: string;
  displayName: string;
  summary: string;
  tags: unknown;
  artifactPathname: string;
  artifactSha256: string;
  artifactByteLength: number;
  artifactStorageContentType: string;
  publishedAt: Date;
  yankedAt: Date | null;
  availabilityRevision: number;
  availabilityUpdatedAt: Date;
}>;

type FrozenReleaseSource = Extract<RegistrySnapshotPublicationSourceReadData, {
  kind: 'release_published';
}>;

/** The frozen release facts a current release projection is checked against. */
type FrozenRelease = Readonly<{
  releasePublicationId: string;
  plannedReleaseId: string;
  package: Readonly<{ packageRecordId: string; packageId: string }>;
  release: RegistryAvailablePackageReleaseV6;
}>;

function fail(
  code: 'not_found' | 'state_conflict' | 'data_integrity',
  message: string,
  cause?: unknown,
): never {
  throw new RegistryPublicationPersistenceError(
    code,
    message,
    cause === undefined ? undefined : { cause },
  );
}

function parseFrozenReleaseSource(
  envelope: unknown,
  expectedHash: string,
): FrozenReleaseSource {
  try {
    if (canonicalJsonSha256(envelope) !== expectedHash) {
      throw new TypeError('Registry source hash mismatch');
    }
    const source = registrySnapshotPublicationSourceCodec.decode(envelope).data;
    if (source.kind !== 'release_published') {
      throw new TypeError('Registry source is not a release publication');
    }
    return source;
  } catch (error) {
    fail('data_integrity', 'Registry release source history is invalid', error);
  }
}

/**
 * Reads succeeded release sources by request, each after the source hash its
 * published snapshot bound.
 */
const readFrozenReleaseSources = Effect.fn('registry.publication.read-frozen-release-sources')(function* (
  transaction: WorkshopDatabaseTransaction,
  requests: readonly Readonly<{ requestId: string; sourceHash: string }>[],
): Effect.fn.Return<ReadonlyMap<string, FrozenReleaseSource>, unknown> {
  const rows = yield* awaitPort(transaction.select({
    requestId: workshopRegistryPublicationRequests.requestId,
    sourceEnvelope: workshopRegistryPublicationRequests.sourceEnvelope,
    sourceHash: workshopRegistryPublicationRequests.sourceHash,
  }).from(workshopRegistryPublicationRequests).where(inArray(
    workshopRegistryPublicationRequests.requestId,
    requests.map(({ requestId }) => requestId),
  )));
  const rowByRequestId = new Map(rows.map((row) => [row.requestId, row]));
  return new Map(requests.map((request) => {
    const row = rowByRequestId.get(request.requestId);
    if (row === undefined || row.sourceHash !== request.sourceHash) {
      fail('data_integrity', 'Registry release source history is invalid');
    }
    return [
      request.requestId,
      parseFrozenReleaseSource(row.sourceEnvelope, request.sourceHash),
    ] as const;
  }));
});

function projectCurrentRelease(
  row: ReleaseRow,
  frozen: FrozenRelease,
): RegistryAvailablePackageReleaseV6 {
  const source = frozen.release;
  const tags = workshopPackageTagsSchema.safeParse(row.tags);
  if (
    frozen.releasePublicationId !== row.releasePublicationId
    || frozen.plannedReleaseId !== row.releaseId
    || frozen.package.packageRecordId !== row.packageRecordId
    || frozen.package.packageId !== row.packageId
    || source.availability !== 'available'
    || source.version !== row.version
    || source.displayName !== row.displayName
    || source.summary !== row.summary
    || !tags.success
    || requireCanonicalJson(source.tags) !== requireCanonicalJson(tags.data)
    || source.publishedAt !== row.publishedAt.toISOString()
    || ('pathname' in source.artifact
      && source.artifact.pathname !== row.artifactPathname)
    || source.artifact.sha256 !== row.artifactSha256
    || source.artifact.byteLength !== row.artifactByteLength
    || row.artifactStorageContentType !== DYMOD_ARTIFACT_STORAGE_CONTENT_TYPE
    || !Number.isSafeInteger(row.availabilityRevision)
    || row.availabilityRevision < 0
    || row.availabilityUpdatedAt.getTime() < row.publishedAt.getTime()
  ) {
    fail('data_integrity', 'Registry release authority diverged from frozen history');
  }
  const current = registryAvailablePackageReleaseSchemaV6.parse(source);
  if (row.yankedAt === null) return current;
  if (row.yankedAt.getTime() !== row.availabilityUpdatedAt.getTime()) {
    fail('data_integrity', 'Registry release availability time is invalid');
  }
  return {
    ...current,
    availability: 'yanked',
    artifact: {
      sha256: source.artifact.sha256,
      byteLength: source.artifact.byteLength,
      mediaType: source.artifact.mediaType,
    },
  };
}

const releaseAddressSchema = z.strictObject({
  packageRecordId: uuidV7Schema,
  releaseId: uuidV7Schema,
});

export function createDrizzleRegistryAvailabilityAuthorityPersistence(
  environment: RegistryPublicationEnvironment,
  publication: Pick<
    RegistryPublicationPersistence<WorkshopDatabaseTransaction>,
    'lockPackageWithdrawalReservation'
  >,
): RegistryAvailabilityAuthorityPersistence<WorkshopDatabaseTransaction> {
  /**
   * Governance producers always enter the shared lock graph through the owner
   * profile, then the package. The unlocked hint is revalidated after the
   * package lock; a concurrent owner rewrite is rejected instead of acquiring
   * a new profile lock out of order.
   */
  const lockOwnerProfileThenPackage = Effect.fn('registry.publication.lock-owner-profile-then-package')(function* (
    transaction: WorkshopDatabaseTransaction,
    packageRecordId: string,
  ): Effect.fn.Return<void, unknown> {
    const [hint] = yield* awaitPort(transaction.select({
      packageType: workshopPackages.type,
      ownerProfileId: workshopPackages.ownerProfileId,
    }).from(workshopPackages).where(eq(
      workshopPackages.packageRecordId,
      packageRecordId,
    )).limit(1));
    if (hint === undefined) {
      fail('not_found', 'Registry package authority was not found');
    }
    if (
      (hint.packageType === 'mod' && hint.ownerProfileId === null)
      || (hint.packageType === 'dlc' && hint.ownerProfileId !== null)
    ) {
      fail('data_integrity', 'Registry package owner authority is missing');
    }
    const owner = hint.ownerProfileId === null
      ? null
      : (yield* awaitPort(transaction.select({
          profileId: workshopPublisherProfiles.profileId,
        }).from(workshopPublisherProfiles).where(eq(
          workshopPublisherProfiles.profileId,
          hint.ownerProfileId,
        )).limit(1).for(WORKSHOP_PROFILE_ROW_LOCK)))[0] ?? null;
    if (hint.packageType === 'mod' && owner === null) {
      fail('data_integrity', 'Registry package owner authority is missing');
    }
    const [locked] = yield* awaitPort(transaction.select({
      packageType: workshopPackages.type,
      ownerProfileId: workshopPackages.ownerProfileId,
    }).from(workshopPackages).where(eq(
      workshopPackages.packageRecordId,
      packageRecordId,
    )).limit(1).for('update'));
    if (locked === undefined) {
      fail('not_found', 'Registry package authority was not found');
    }
    if (
      locked.packageType !== hint.packageType
      || locked.ownerProfileId !== (owner?.profileId ?? null)
    ) {
      fail('state_conflict', 'Registry package owner changed during authority lock');
    }
  });

  const readPackageBase = Effect.fn('registry.publication.read-package-base')(function* (
    transaction: WorkshopDatabaseTransaction,
    packageRecordIdInput: string,
  ): Effect.fn.Return<RegistryReleasePackageAuthorityBase, unknown> {
    const packageRecordId = uuidV7Schema.parse(packageRecordIdInput);
    yield* lockOwnerProfileThenPackage(transaction, packageRecordId);
    const [pkg] = yield* awaitPort(transaction.select({
      packageRecordId: workshopPackages.packageRecordId,
      packageId: workshopPackages.packageId,
      type: workshopPackages.type,
      publisherId: workshopPackages.publisherId,
      ownerPublisherId: workshopPublisherProfiles.publisherId,
      publicDisplayName: workshopPublisherProfiles.publicDisplayName,
        publicAvatarUrl: workshopPublisherProfiles.publicAvatarUrl,
      publicProjectionRevision: workshopPublisherProfiles.publicProjectionRevision,
      publicProjectionChangedAt: workshopPublisherProfiles.publicProjectionChangedAt,
      firstPublishedAt: workshopPackages.firstPublishedAt,
      deletedAt: workshopPackages.deletedAt,
      availabilityRevision: workshopPackages.availabilityRevision,
      availabilityUpdatedAt: workshopPackages.availabilityUpdatedAt,
    }).from(workshopPackages).leftJoin(
      workshopPublisherProfiles,
      eq(workshopPublisherProfiles.profileId, workshopPackages.ownerProfileId),
    ).where(eq(workshopPackages.packageRecordId, packageRecordId)).limit(1));
    if (pkg === undefined || pkg.packageId === null) {
      fail('not_found', 'Registry package authority was not found');
    }
    if (
      !Number.isSafeInteger(pkg.availabilityRevision)
      || pkg.availabilityRevision < 0
      || (pkg.availabilityRevision % 2 === 1) !== (pkg.deletedAt !== null)
      || (pkg.deletedAt !== null
        && pkg.deletedAt.getTime() !== pkg.availabilityUpdatedAt.getTime())
    ) {
      fail('data_integrity', 'Registry package availability authority is invalid');
    }
    if (
      pkg.type === 'mod'
      && (
        pkg.publisherId === null
        || pkg.publisherId !== pkg.ownerPublisherId
        || pkg.publicDisplayName === null
        || pkg.publicProjectionRevision === null
        || !Number.isSafeInteger(pkg.publicProjectionRevision)
        || pkg.publicProjectionRevision < 0
        || pkg.publicProjectionChangedAt === null
      )
    ) {
      fail('data_integrity', 'Registry package publisher authority is invalid');
    }

    const packageProjection = registryReleasePublishedPackageSchemaV2.parse(
      pkg.type === 'dlc'
        ? {
            packageRecordId,
            packageId: pkg.packageId,
            type: 'dlc',
            publisher: null,
          }
        : {
            packageRecordId,
            packageId: pkg.packageId,
            type: 'mod',
            publisher: {
              publisherId: pkg.publisherId,
              currentDisplayName: pkg.publicDisplayName,
              currentAvatarUrl: pkg.publicAvatarUrl,
            },
          },
    );
    const publisherAuthority = pkg.type === 'dlc'
      ? { type: 'dlc' as const, publisher: null }
      : {
          type: 'mod' as const,
          publisher: {
            publisherId: pkg.publisherId!,
            publicProjectionRevision: pkg.publicProjectionRevision!,
            publicProjectionChangedAt: pkg.publicProjectionChangedAt!.toISOString(),
          },
        };

    const lockedReleaseIds = yield* awaitPort(transaction.select({
      releaseId: workshopPackageReleases.releaseId,
    }).from(workshopPackageReleases).where(eq(
      workshopPackageReleases.packageRecordId,
      packageRecordId,
    )).orderBy(asc(workshopPackageReleases.releaseId)).for('update'));
    const releases = lockedReleaseIds.length === 0
      ? []
      : (yield* awaitPort(transaction.select({
          releaseId: workshopPackageReleases.releaseId,
          releasePublicationId: workshopPackageReleases.releasePublicationId,
          packageRecordId: workshopPackageReleases.packageRecordId,
          packageId: workshopPackages.packageId,
          version: workshopPackageReleases.version,
          displayName: workshopPackageReleases.displayName,
          summary: workshopPackageReleases.summary,
          tags: workshopPackageReleases.tags,
          artifactPathname: workshopReleasePublicationObjects.pathname,
          artifactSha256: workshopReleasePublicationObjects.sha256,
          artifactByteLength: workshopReleasePublicationObjects.byteLength,
          artifactStorageContentType: workshopReleasePublicationObjects.contentType,
          publishedAt: workshopPackageReleases.publishedAt,
          yankedAt: workshopPackageReleases.yankedAt,
          availabilityRevision: workshopPackageReleases.availabilityRevision,
          availabilityUpdatedAt: workshopPackageReleases.availabilityUpdatedAt,
        }).from(workshopPackageReleases).innerJoin(
          workshopPackages,
          eq(
            workshopPackages.packageRecordId,
            workshopPackageReleases.packageRecordId,
          ),
        ).innerJoin(
          workshopReleasePublicationObjects,
          eq(
            workshopReleasePublicationObjects.objectId,
            workshopPackageReleases.artifactObjectId,
          ),
        ).where(inArray(
          workshopPackageReleases.releaseId,
          lockedReleaseIds.map(({ releaseId }) => releaseId),
        )).orderBy(asc(workshopPackageReleases.releaseId))));
    if (releases.length === 0) {
      return Object.freeze({
        package: packageProjection,
        releases: Object.freeze([]),
        availability: pkg.deletedAt === null ? 'available' : 'withdrawn',
        availabilityRevision: pkg.availabilityRevision,
        availabilityUpdatedAt: pkg.availabilityUpdatedAt.toISOString(),
        publisherAuthority,
      });
    }
    const releaseIds = releases.map(({ releaseId }) => releaseId);
    const publicationIds = releases.map(({ releasePublicationId }) => releasePublicationId);

    const requests = yield* awaitPort(transaction.select({
      requestId: workshopRegistryPublicationRequests.requestId,
      packageRecordId: workshopRegistryPublicationRequests.packageRecordId,
      releasePublicationId: workshopRegistryPublicationRequests.releasePublicationId,
      plannedReleaseId: workshopRegistryPublicationRequests.plannedReleaseId,
      sourceChangedAt: workshopRegistryPublicationRequests.sourceChangedAt,
      sourceHash: workshopRegistryPublicationRequests.sourceHash,
      allocatedGeneration: workshopRegistryPublicationRequests.allocatedGeneration,
    }).from(workshopRegistryPublicationRequests).where(and(
      eq(workshopRegistryPublicationRequests.environment, environment),
      eq(workshopRegistryPublicationRequests.trustDomain, environment),
      eq(workshopRegistryPublicationRequests.kind, 'release_published'),
      eq(workshopRegistryPublicationRequests.status, 'succeeded'),
      eq(workshopRegistryPublicationRequests.packageRecordId, packageRecordId),
      inArray(
        workshopRegistryPublicationRequests.releasePublicationId,
        publicationIds,
      ),
    )));
    const requestByReleaseId = new Map<string, typeof requests[number]>();
    for (const request of requests) {
      if (request.plannedReleaseId === null || requestByReleaseId.has(
        request.plannedReleaseId,
      )) {
        fail('data_integrity', 'Registry release request history is ambiguous');
      }
      requestByReleaseId.set(request.plannedReleaseId, request);
    }
    if (
      pkg.firstPublishedAt === null
      || requestByReleaseId.size !== releases.length
    ) {
      fail('data_integrity', 'Registry release visibility history is incomplete');
    }

    const [snapshots, objects] = yield* Effect.all([awaitPort(transaction.select().from(workshopRegistrySnapshots).where(inArray(
        workshopRegistrySnapshots.requestId,
        requests.map(({ requestId }) => requestId),
      ))), awaitPort(transaction.select().from(workshopRegistryObjects).where(and(
        eq(workshopRegistryObjects.environment, environment),
        eq(workshopRegistryObjects.kind, 'release_document'),
        inArray(workshopRegistryObjects.plannedReleaseId, releaseIds),
      )))], { concurrency: 'unbounded' });
    const snapshotByRequestId = new Map<string, typeof snapshots[number]>();
    for (const snapshot of snapshots) {
      if (snapshotByRequestId.has(snapshot.requestId)) {
        fail('data_integrity', 'Registry release snapshot history is ambiguous');
      }
      snapshotByRequestId.set(snapshot.requestId, snapshot);
    }
    const objectByReleaseId = new Map<string, typeof objects[number]>();
    for (const object of objects) {
      if (
        object.plannedReleaseId === null
        || objectByReleaseId.has(object.plannedReleaseId)
      ) {
        fail('data_integrity', 'Registry ReleaseDocument history is ambiguous');
      }
      objectByReleaseId.set(object.plannedReleaseId, object);
    }
    if (
      snapshotByRequestId.size !== releases.length
      || objectByReleaseId.size !== releases.length
    ) {
      fail('data_integrity', 'Registry release publication closure is incomplete');
    }

    const ledger = releases.map((release) => {
      if (
        release.artifactSha256 === null
        || release.artifactByteLength === null
        || release.artifactStorageContentType === null
      ) {
        fail('data_integrity', 'Registry release artifact authority is incomplete');
      }
      const request = requestByReleaseId.get(release.releaseId);
      const object = objectByReleaseId.get(release.releaseId);
      const snapshot = request === undefined
        ? undefined
        : snapshotByRequestId.get(request.requestId);
      if (
        request === undefined
        || object === undefined
        || snapshot === undefined
        || request.packageRecordId !== release.packageRecordId
        || request.releasePublicationId !== release.releasePublicationId
        || request.plannedReleaseId !== release.releaseId
        || request.sourceChangedAt?.getTime() !== release.publishedAt.getTime()
        || request.allocatedGeneration === null
        || snapshot.requestId !== request.requestId
        || snapshot.sourceHash !== request.sourceHash
        || snapshot.environment !== environment
        || snapshot.trustDomain !== environment
        || snapshot.generation !== request.allocatedGeneration
        || snapshot.status !== 'published'
        || snapshot.publishedAt === null
        || object.environment !== environment
        || object.trustDomain !== environment
        || object.kind !== 'release_document'
        || object.status !== 'verified'
        || object.mediaType !== 'application/json'
        || object.contentEncoding !== null
        || object.releasePublicationId !== release.releasePublicationId
        || object.plannedReleaseId !== release.releaseId
      ) {
        fail('data_integrity', 'Registry release ledger is incomplete');
      }
      const row: ReleaseRow = {
        ...release,
        artifactSha256: release.artifactSha256,
        artifactByteLength: release.artifactByteLength,
        artifactStorageContentType: release.artifactStorageContentType,
      };
      return { row, request, object, generation: request.allocatedGeneration };
    });

    // History is rebuilt from the newest succeeded release source, read after
    // its original database source hash and complete decode. Preparation
    // stored that source only when its frozen target equalled this reader's
    // projection, and Index composition published it only when its history
    // matched the published Index. Its target therefore carries every earlier
    // release as this reader would derive it from that release's own source;
    // only availability is current, and it comes from the row. A release the
    // target does not carry is read from its own source, and every release is
    // still checked against its row and ledger. A source version that stops
    // freezing the complete targetPackage must revisit this reader.
    const newest = ledger.reduce((latest, entry) => (
      entry.generation > latest.generation ? entry : latest
    ));
    const newestSource = (yield* readFrozenReleaseSources(
      transaction,
      [newest.request],
    )).get(newest.request.requestId)!;
    const carried = new Map(newestSource.targetPackage.releases.map(
      (release) => [release.version, release] as const,
    ));
    const uncarried = ledger.filter((entry) => (
      entry !== newest && !carried.has(entry.row.version)
    ));
    const ownSources = uncarried.length === 0
      ? new Map<string, FrozenReleaseSource>()
      : (yield* readFrozenReleaseSources(
          transaction,
          uncarried.map(({ request }) => request),
        ));

    const projectedReleases = ledger.map(({ row, request, object }) => {
      const carriedRelease = carried.get(row.version);
      const frozen: FrozenRelease = request === newest.request
        ? newestSource
        : carriedRelease === undefined
          ? ownSources.get(request.requestId)!
          : {
              // The ledger pass bound these to the request columns, which the
              // request CHECK binds to that request's own source.
              releasePublicationId: row.releasePublicationId,
              plannedReleaseId: row.releaseId,
              package: newestSource.package,
              release: { ...carriedRelease, availability: 'available' },
            };
      if (
        object.pathname !== frozen.release.releaseDocument.pathname
        || object.canonicalSha256 !== frozen.release.releaseDocument.sha256
        || object.canonicalByteLength !== frozen.release.releaseDocument.byteLength
        || object.representationSha256 !== frozen.release.releaseDocument.sha256
        || object.representationByteLength !== frozen.release.releaseDocument.byteLength
      ) {
        fail('data_integrity', 'Registry ReleaseDocument ledger diverged');
      }
      return projectCurrentRelease(row, frozen);
    }).sort((left, right) => semver.rcompare(left.version, right.version));

    return Object.freeze({
      package: packageProjection,
      releases: Object.freeze(projectedReleases),
      availability: pkg.deletedAt === null ? 'available' : 'withdrawn',
      availabilityRevision: pkg.availabilityRevision,
      availabilityUpdatedAt: pkg.availabilityUpdatedAt.toISOString(),
      publisherAuthority,
    });
  });

  const readPackageTarget = Effect.fn('registry.publication.read-package-target')(function* (
    transaction: WorkshopDatabaseTransaction,
    packageRecordId: string,
  ): Effect.fn.Return<RegistryPackageAvailabilityTarget, unknown> {
    const base = yield* readPackageBase(transaction, packageRecordId);
    if (base.releases.length === 0 || base.availabilityRevision <= 0) {
      fail('data_integrity', 'Registry package mutation authority is incomplete');
    }
    let available: RegistryAvailablePackageV6;
    try {
      available = registryAvailablePackageSchemaV6.parse({
        packageId: base.package.packageId,
        type: base.package.type,
        availability: 'available',
        publisher: base.package.publisher,
        releases: base.releases,
      });
    } catch (error) {
      fail('data_integrity', 'Registry package target projection is invalid', error);
    }
    return Object.freeze({
      sourceChangedAt: base.availabilityUpdatedAt,
      source: base.availability === 'available'
        ? {
            kind: 'package_restored' as const,
            packageRecordId: base.package.packageRecordId,
            availabilityRevision: base.availabilityRevision,
            availabilityUpdatedAt: base.availabilityUpdatedAt,
            package: available,
          }
        : {
            kind: 'package_withdrawn' as const,
            packageRecordId: base.package.packageRecordId,
            availabilityRevision: base.availabilityRevision,
            availabilityUpdatedAt: base.availabilityUpdatedAt,
            package: projectRegistryWithdrawnPackageV1(available),
          },
    });
  });

  const authority: RegistryAvailabilityAuthorityPersistence<
    WorkshopDatabaseTransaction
  > = {
    lockPackageWithdrawalReservation(
      transaction: WorkshopDatabaseTransaction,
      input,
    ) {
      return publication.lockPackageWithdrawalReservation(transaction, input);
    },

    readCurrentPackageAvailabilityTarget: promiseFunction(readPackageTarget),
    readCurrentReleasePackageAuthorityBase: promiseFunction(readPackageBase),

    readCurrentReleaseAvailabilityTarget(
      transaction: WorkshopDatabaseTransaction,
      inputValue: Readonly<{ packageRecordId: string; releaseId: string }>,
    ): Promise<RegistryReleaseAvailabilityTarget> {
      return runPromise(Effect.gen(function* () {
        const input = releaseAddressSchema.parse(inputValue);
        yield* lockOwnerProfileThenPackage(transaction, input.packageRecordId);
        const [lockedRelease] = yield* awaitPort(transaction.select({
          releaseId: workshopPackageReleases.releaseId,
        }).from(workshopPackageReleases).where(and(
          eq(workshopPackageReleases.packageRecordId, input.packageRecordId),
          eq(workshopPackageReleases.releaseId, input.releaseId),
        )).limit(1).for('update'));
        const [release] = lockedRelease
          ? (yield* awaitPort(transaction.select({
              releaseId: workshopPackageReleases.releaseId,
              packageRecordId: workshopPackageReleases.packageRecordId,
              packageId: workshopPackages.packageId,
              version: workshopPackageReleases.version,
              artifactPathname: workshopReleasePublicationObjects.pathname,
              yankedAt: workshopPackageReleases.yankedAt,
              availabilityRevision: workshopPackageReleases.availabilityRevision,
              availabilityUpdatedAt: workshopPackageReleases.availabilityUpdatedAt,
            }).from(workshopPackageReleases).innerJoin(
              workshopPackages,
              eq(
                workshopPackages.packageRecordId,
                workshopPackageReleases.packageRecordId,
              ),
            ).innerJoin(
              workshopReleasePublicationObjects,
              eq(
                workshopReleasePublicationObjects.objectId,
                workshopPackageReleases.artifactObjectId,
              ),
            ).where(eq(
              workshopPackageReleases.releaseId,
              lockedRelease.releaseId,
            ))))
          : [];
        if (release === undefined) {
          fail('not_found', 'Registry release availability authority was not found');
        }
        if (!Number.isSafeInteger(release.availabilityRevision)
          || release.availabilityRevision <= 0
          || (release.availabilityRevision % 2 === 1) !== (release.yankedAt !== null)
          || (release.yankedAt !== null
            && release.yankedAt.getTime()
              !== release.availabilityUpdatedAt.getTime())) {
          fail('data_integrity', 'Registry release availability revision is invalid');
        }
        const sourceChangedAt = release.availabilityUpdatedAt.toISOString();
        return Object.freeze({
          packageRecordId: release.packageRecordId,
          sourceChangedAt,
          source: release.yankedAt === null
            ? {
                kind: 'release_restored' as const,
                packageId: release.packageId,
                version: release.version,
                releaseId: release.releaseId,
                availabilityRevision: release.availabilityRevision,
                availabilityUpdatedAt: sourceChangedAt,
                artifactPathname: release.artifactPathname,
              }
            : {
                kind: 'release_yanked' as const,
                packageId: release.packageId,
                version: release.version,
                releaseId: release.releaseId,
                availabilityRevision: release.availabilityRevision,
                availabilityUpdatedAt: sourceChangedAt,
              },
        });
      }));
    },

    readCurrentPublisherProfileTarget(
      transaction: WorkshopDatabaseTransaction,
      publisherIdInput: string,
    ): Promise<RegistryPublisherProfileTarget | null> {
      return runPromise(Effect.gen(function* () {
        const publisherId = publisherIdSchema.parse(publisherIdInput);
        const [profile] = yield* awaitPort(transaction.select({
          profileId: workshopPublisherProfiles.profileId,
          publisherId: workshopPublisherProfiles.publisherId,
          publicDisplayName: workshopPublisherProfiles.publicDisplayName,
          publicAvatarUrl: workshopPublisherProfiles.publicAvatarUrl,
          publicProjectionRevision: workshopPublisherProfiles.publicProjectionRevision,
          publicProjectionChangedAt: workshopPublisherProfiles.publicProjectionChangedAt,
        }).from(workshopPublisherProfiles).where(eq(
          workshopPublisherProfiles.publisherId,
          publisherId,
        )).limit(1).for(WORKSHOP_PROFILE_ROW_LOCK));
        if (profile === undefined) {
          fail('not_found', 'Registry publisher profile authority was not found');
        }
        if (
          !Number.isSafeInteger(profile.publicProjectionRevision)
          || profile.publicProjectionRevision < 0
        ) {
          fail('data_integrity', 'Registry publisher profile revision is invalid');
        }

        // Lock every owned package in canonical order. A first publication may
        // already have entered the Registry queue while `firstPublishedAt` is
        // still null; locking the complete owner set closes that hand-off race.
        const ownedPackages = yield* awaitPort(transaction.select({
          packageRecordId: workshopPackages.packageRecordId,
          ownerProfileId: workshopPackages.ownerProfileId,
          publisherId: workshopPackages.publisherId,
          packageId: workshopPackages.packageId,
          firstPublishedAt: workshopPackages.firstPublishedAt,
          deletedAt: workshopPackages.deletedAt,
        }).from(workshopPackages).where(and(
          eq(workshopPackages.ownerProfileId, profile.profileId),
        )).orderBy(asc(workshopPackages.packageRecordId)).for('update'));
        if (ownedPackages.some(({ publisherId: packagePublisherId }) => (
          packagePublisherId !== null && packagePublisherId !== profile.publisherId
        ))) {
          fail('data_integrity', 'Registry publisher package authority is invalid');
        }
        const activeModPackages = ownedPackages.filter((pkg) => (
          pkg.publisherId === profile.publisherId
          && pkg.packageId !== null
          && pkg.deletedAt === null
        ));
        if (activeModPackages.length === 0) return null;
        const inFlightPackageIds = new Set((yield* awaitPort(transaction.select({
          packageRecordId: workshopRegistryPublicationRequests.packageRecordId,
        }).from(workshopRegistryPublicationRequests).where(and(
          eq(workshopRegistryPublicationRequests.environment, environment),
          eq(workshopRegistryPublicationRequests.trustDomain, environment),
          eq(workshopRegistryPublicationRequests.kind, 'release_published'),
          inArray(
            workshopRegistryPublicationRequests.status,
            ['pending', 'running', 'succeeded'],
          ),
          inArray(
            workshopRegistryPublicationRequests.packageRecordId,
            activeModPackages.map(({ packageRecordId }) => packageRecordId),
          ),
        )))).flatMap(({ packageRecordId }) => (
          packageRecordId === null ? [] : [packageRecordId]
        )));
        const hasPublicOrQueuedPackage = activeModPackages.some((pkg) => (
          pkg.firstPublishedAt !== null || inFlightPackageIds.has(pkg.packageRecordId)
        ));
        if (!hasPublicOrQueuedPackage) return null;

        const sourceChangedAt = profile.publicProjectionChangedAt.toISOString();
        return Object.freeze({
          sourceChangedAt,
          source: {
            kind: 'publisher_profile_changed' as const,
            publisherId: profile.publisherId,
            publisher: {
              publisherId: profile.publisherId,
              currentDisplayName: profile.publicDisplayName,
              currentAvatarUrl: profile.publicAvatarUrl,
            },
            publicProjectionRevision: profile.publicProjectionRevision,
            publicProjectionChangedAt: sourceChangedAt,
          },
        });
      }));
    },
  };
  return Object.freeze(authority);
}

export function createDrizzleRegistryAvailabilityGovernanceProducer(
  input: Readonly<{
    environment: RegistryPublicationEnvironment;
    publication: RegistryPublicationPersistence<WorkshopDatabaseTransaction>;
    generateId?: () => string;
  }>,
): RegistryAvailabilityGovernanceProducer<WorkshopDatabaseTransaction> {
  return createRegistryAvailabilityGovernanceProducer({
    environment: input.environment,
    publication: input.publication,
    authority: createDrizzleRegistryAvailabilityAuthorityPersistence(
      input.environment,
      input.publication,
    ),
    generateId: input.generateId ?? uuidV7,
  });
}
