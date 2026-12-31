import 'server-only';

import { and, asc, eq, inArray, isNotNull, or, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import * as z from 'zod';

import { registryTrustDomainSchema } from '@daoyuan/domain/registry/authority';
import { packageVersionSchema, publisherIdSchema } from '@daoyuan/domain/mod-content/manifest';
import { packageIdSchemaV1 } from '@daoyuan/domain/mod-content/primitives';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import {
  workshopPackageReleases,
  workshopPackages,
  workshopRegistryPublicationRequests,
  workshopRegistryRequestKind,
  workshopRegistrySnapshots,
  workshopRegistryRequestStatus,
} from '@daoyuan/database/workshop/schema';
import { REGISTRY_CONSUMER_CACHE_REFRESH_MAX_REQUESTS } from '@daoyuan/registry/domain/consumer-cache-invalidation';
import * as Effect from 'effect/Effect';

import {
  uuidV7Schema,
  environmentSchema,
  packagesInputSchema,
  requestIdSchema,
} from './persistence-inputs';
import {
  parseInput,
  persistenceError,
} from './drizzle-persistence-records';
import type {
  RegistryConsumerCachePackageRead,
  RegistryConsumerCacheRequestRead,
  RegistryConsumerCachePackagesInput,
} from './persistence';
import { awaitPort } from '@daoyuan/effect-kit/ports';

const requestIdsInputSchema = z.array(requestIdSchema)
  .min(1)
  .max(REGISTRY_CONSUMER_CACHE_REFRESH_MAX_REQUESTS);

const requestRowSchema = z.object({
  requestId: requestIdSchema,
  environment: environmentSchema,
  trustDomain: registryTrustDomainSchema,
  status: z.enum(workshopRegistryRequestStatus.enumValues),
  kind: z.enum(workshopRegistryRequestKind.enumValues),
  openingDirectoryChanged: z.boolean(),
  publisherProjectionChanged: z.boolean(),
});

function invalidScopeFacts(cause?: unknown): never {
  throw persistenceError('data_integrity', 'Stored Registry cache scope facts are invalid', cause);
}

/** A stored fact that fails its owning schema is data integrity, never a retryable read. */
function decodeFact<Schema extends z.ZodType>(schema: Schema, value: unknown): z.output<Schema> {
  const result = schema.safeParse(value);
  return result.success ? result.data : invalidScopeFacts(result.error);
}

/**
 * Projects each request's scope facts from its row, its package row and, for
 * yank and restore, its release row. `{data,publisherId}` is the same path in
 * every stored source version; the rest of the source is never selected.
 * The directory counts as unchanged only when the request's snapshot and the
 * snapshot it succeeded both pin the same directory object, which is one row
 * per content identity, or both pin none. Publisher convergence is the fact
 * the writer recorded on the snapshot when it composed it. A delayed refresh
 * so reads what that publication did, never the latest state; a snapshot
 * without the fact, or a request without a snapshot, counts as changed.
 */
export const readConsumerCacheRequests = Effect.fn('registry.publication.persistence.read-consumer-cache-requests')(function* (
  transaction: WorkshopDatabaseTransaction,
  requestIdsInput: readonly string[],
): Effect.fn.Return<readonly RegistryConsumerCacheRequestRead[], unknown> {
  const requestIds = [...new Set(parseInput(requestIdsInputSchema, requestIdsInput))];
  const request = workshopRegistryPublicationRequests;
  const snapshot = workshopRegistrySnapshots;
  const previousSnapshot = alias(workshopRegistrySnapshots, 'previous_snapshot');
  const rows = yield* awaitPort(transaction.select({
    requestId: request.requestId,
    environment: request.environment,
    trustDomain: request.trustDomain,
    status: request.status,
    kind: request.kind,
    packageRecordId: request.packageRecordId,
    packageId: workshopPackages.packageId,
    version: workshopPackageReleases.version,
    publisherId: sql<string | null>`case when ${request.kind} = 'publisher_profile_changed'
      then ${request.sourceEnvelope} #>> '{data,publisherId}' end`,
    // Two absent pins (historical Indexes without a directory) are the same
    // directory; a request without a snapshot or predecessor is unknown.
    openingDirectoryChanged: sql<boolean>`case
      when ${snapshot.snapshotId} is null or ${previousSnapshot.snapshotId} is null then true
      else ${snapshot.openingDirectoryObjectId} is distinct from ${previousSnapshot.openingDirectoryObjectId} end`,
    publisherProjectionChanged: sql<boolean>`coalesce(${snapshot.publisherProjectionChanged}, true)`,
  }).from(request)
    .leftJoin(snapshot, eq(snapshot.requestId, request.requestId))
    .leftJoin(previousSnapshot, eq(previousSnapshot.snapshotId, snapshot.previousSnapshotId))
    .leftJoin(workshopPackages, eq(workshopPackages.packageRecordId, request.packageRecordId))
    // release_id is null for every kind but yank and restore.
    .leftJoin(workshopPackageReleases, and(
      eq(workshopPackageReleases.packageRecordId, request.packageRecordId),
      eq(workshopPackageReleases.releaseId, request.releaseId),
    ))
    .where(inArray(request.requestId, requestIds)));

  return rows.map((row): RegistryConsumerCacheRequestRead => {
    const { kind, ...base } = decodeFact(requestRowSchema, row);
    if (base.environment !== base.trustDomain) invalidScopeFacts();
    switch (kind) {
      case 'card_manifests_changed':
      case 'snapshot_renewal':
        return Object.freeze({ ...base, kind });
      case 'publisher_profile_changed':
        return Object.freeze({ ...base, kind, publisherId: decodeFact(publisherIdSchema, row.publisherId) });
      case 'release_published':
      case 'package_withdrawn':
      case 'package_restored':
        return Object.freeze({
          ...base,
          kind,
          packageRecordId: decodeFact(uuidV7Schema, row.packageRecordId),
          packageId: decodeFact(packageIdSchemaV1, row.packageId),
        });
      case 'release_yanked':
      case 'release_restored':
        return Object.freeze({
          ...base,
          kind,
          packageRecordId: decodeFact(uuidV7Schema, row.packageRecordId),
          packageId: decodeFact(packageIdSchemaV1, row.packageId),
          version: decodeFact(packageVersionSchema, row.version),
        });
    }
  });
});

/**
 * Projects the named package records and every first-published MOD package of
 * the named publishers with the versions of their release rows in one
 * environment. Withdrawn packages and yanked releases stay included: their
 * pages exist and still show them.
 */
export const readConsumerCachePackages = Effect.fn('registry.publication.persistence.read-consumer-cache-packages')(function* (
  transaction: WorkshopDatabaseTransaction,
  inputValue: RegistryConsumerCachePackagesInput,
): Effect.fn.Return<readonly RegistryConsumerCachePackageRead[], unknown> {
  const input = parseInput(packagesInputSchema, inputValue);
  const packageRecordIds = [...new Set(input.packageRecordIds)];
  const publisherIds = [...new Set(input.publisherIds)];
  if (packageRecordIds.length === 0 && publisherIds.length === 0) return [];

  const rows = yield* awaitPort(transaction.select({
    packageRecordId: workshopPackages.packageRecordId,
    packageId: workshopPackages.packageId,
    version: workshopPackageReleases.version,
  }).from(workshopPackages)
    .leftJoin(workshopPackageReleases, and(
      eq(workshopPackageReleases.packageRecordId, workshopPackages.packageRecordId),
      eq(workshopPackageReleases.environment, input.environment),
    ))
    .where(or(
      packageRecordIds.length === 0
        ? undefined
        : inArray(workshopPackages.packageRecordId, packageRecordIds),
      publisherIds.length === 0
        ? undefined
        : and(
          eq(workshopPackages.type, 'mod'),
          inArray(workshopPackages.publisherId, publisherIds),
          isNotNull(workshopPackages.firstPublishedAt),
        ),
    ))
    .orderBy(asc(workshopPackages.packageId), asc(workshopPackageReleases.version)));

  const packages = new Map<string, { packageRecordId: string; packageId: string; versions: string[] }>();
  for (const row of rows) {
    let pkg = packages.get(row.packageRecordId);
    if (pkg === undefined) {
      pkg = {
        packageRecordId: row.packageRecordId,
        packageId: decodeFact(packageIdSchemaV1, row.packageId),
        versions: [],
      };
      packages.set(row.packageRecordId, pkg);
    }
    if (row.version !== null) pkg.versions.push(decodeFact(packageVersionSchema, row.version));
  }
  return [...packages.values()].map(({ versions, ...pkg }) => Object.freeze({
    ...pkg,
    versions: Object.freeze(versions),
  }));
});
