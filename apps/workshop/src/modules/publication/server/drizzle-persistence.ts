import 'server-only';

import { createHash } from 'node:crypto';

import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import {
  and,
  asc,
  count,
  desc,
  eq,
  inArray,
  isNull,
  or,
  sql,
} from 'drizzle-orm';
import semver from 'semver';
import { z } from 'zod';

import {
  normalizedPrivateImageMetadataSchemaV1,
  normalizedPrivateImageMetadataSchemaV2,
  type NormalizedPrivateImageMetadata,
  type NormalizedPrivateImageMetadataV1,
} from '@/modules/assets/domain';
import {
  cardComponentIdSchemaV1,
  compareBinaryText,
  trustedCatalogSnapshotCodec,
} from '@/modules/resolution/domain';
import {
  packageReleasePrivateDataSchemaV3,
  publicationAttemptDataSchemaV1,
  publicationAttemptLeaseExpiredFailureV1,
  publicationAttemptSupersededFailureV1,
  publicationFailureCodec,
  privateStoreIdentityForEnvironment,
  publicationObjectLedgerDataSchemaV2,
  publicationObjectPathnameSchema,
  publicationObjectUrl,
  publicationExecutionLeaseDataSchemaV1,
  requireExecutablePublicationBuildPlan,
  type PackageReleasePrivateDataV3,
  type PublicationAttemptDataV1,
  type PublicationBuildDataV1,
  type PublicationObjectLedgerDataV2,
} from '@/modules/publication/domain';
import {
  submissionContentCodec,
  type ValidationSnapshotDataV1,
} from '@/modules/validation/domain';
import type { WorkshopDatabaseTransaction } from '@/modules/identity/server';
import { decodeValidationSnapshot } from '@/modules/validation/server';
import {
  workshopPackageReleaseAssets,
  workshopPackageReleaseAuthoringSnapshots,
  workshopPackageReleaseEntries,
  workshopPackageReleaseRelations,
  workshopPackageReleases,
  workshopPackages,
  workshopPackageVersionWorkflows,
  workshopPrivateImageObjects,
  workshopPublisherProfiles,
  workshopPublicationAttempts,
  workshopPublicationBuilds,
  workshopReleasePublicationObjects,
  workshopReleasePublications,
  workshopSubmissions,
  workshopValidationSnapshots,
} from '@/platform/database/schema';
import type { ServerOwnedBlobPathname } from '@/platform/blob';

import type {
  ClaimPublicationAttemptResult,
  CompletePublicationFinalizationRecord,
  CompletePublicationFinalizationResult,
  FinalizePublicationRecord,
  FinalizePublicationResult,
  FreezePublicationBuildRecord,
  FrozenPublicationBuildResult,
  PublicationArtifactBuildRead,
  PublicationAssetTask,
  PublicationDispatchPreparation,
  PublicationFence,
  PublicationFinalizationRead,
  PublicationFinalizationLock,
  PublicationCurrentEligibilityLock,
  PublicationObjectPlanResult,
  PublicationObjectVerificationRecord,
  PublicationObjectWriteRecord,
  PublicationPersistenceResult,
  PublicationPlanningRead,
  PublicationResolvedAssetSource,
  PublicationStatusRead,
  PublicationVerifiedAsset,
  MaterializeReleaseRecord,
  MaterializeReleaseResult,
  RecordPublicationFailureRecord,
  RegisterManualPublicationRetryRecord,
  RegisterManualPublicationRetryResult,
  VerifiedPublicationEnvelope,
  WorkshopPublicationPersistence,
} from './persistence';
import {
  decodePersistedPublicationBuild,
  decodePersistedPublicationBuildPlan,
  decodePersistedPublicationFailure,
  publicationCanonicalIdentity,
} from './canonical';

const STATUS_ATTEMPT_LIMIT = 100;

const success = <Value>(value: Value): PublicationPersistenceResult<Value> => ({
  ok: true,
  value,
});

const failure = <Value = never>(
  code: Exclude<PublicationPersistenceResult<Value>, { ok: true }>['code'],
): PublicationPersistenceResult<Value> => ({ ok: false, code });

function canonicalHash(value: unknown): string {
  return createHash('sha256')
    .update(requireCanonicalJson(value), 'utf8')
    .digest('hex');
}

function canonicalEqual(left: unknown, right: unknown): boolean {
  try {
    return requireCanonicalJson(left) === requireCanonicalJson(right);
  } catch {
    return false;
  }
}

function iso(value: Date): string {
  return value.toISOString();
}

async function readStatementTimestamp(
  transaction: WorkshopDatabaseTransaction,
): Promise<string> {
  const [row] = await transaction.select({
    // Drizzle maps timestamptz to millisecond-precision Date. Round upward so
    // replaying the value into a later guarded statement cannot move time
    // behind a previous microsecond-precision database update.
    timestamp: sql<Date>`date_trunc('milliseconds', statement_timestamp())
      + interval '1 millisecond'`,
  }).from(sql`(select 1) as workshop_publication_clock`);
  return z.coerce.date().parse(row?.timestamp).toISOString();
}

type PublicationRow = typeof workshopReleasePublications.$inferSelect;
type AttemptRow = typeof workshopPublicationAttempts.$inferSelect;
type ObjectRow = typeof workshopReleasePublicationObjects.$inferSelect;

function decodePlanEnvelope(row: PublicationRow): PublicationPlanningRead['buildPlan'] {
  if (row.executionSchemaVersion !== 2) {
    throw new TypeError('Publication build plan relational identity is invalid');
  }
  const plan = requireExecutablePublicationBuildPlan(
    decodePersistedPublicationBuildPlan(row.inputEnvelope, row.inputHash).data,
  );
  if (
    row.plannedReleaseId !== plan.plannedReleaseId
    || row.releasePublicationId !== plan.sourceLineage.releasePublicationId
    || row.packageRecordId !== plan.sourceLineage.packageRecordId
    || row.packageId !== plan.sourceLineage.packageId
    || row.version !== plan.sourceLineage.version
  ) {
    throw new TypeError('Publication build plan lineage is invalid');
  }
  return Object.freeze({
    data: plan,
    envelope: row.inputEnvelope,
    hash: row.inputHash,
  });
}

function decodePlan(row: PublicationRow) {
  return decodePlanEnvelope(row).data;
}

function mapAttempt(row: AttemptRow): PublicationAttemptDataV1 {
  const hasLease = row.generation !== null
    && row.workflowRunId !== null
    && row.leaseAcquiredAt !== null
    && row.leaseRenewedAt !== null
    && row.leaseExpiresAt !== null;
  const lease = hasLease
    ? publicationExecutionLeaseDataSchemaV1.parse({
        releasePublicationId: row.releasePublicationId,
        attemptId: row.attemptId,
        generation: row.generation,
        workflowRunId: row.workflowRunId,
        acquiredAt: iso(row.leaseAcquiredAt!),
        renewedAt: iso(row.leaseRenewedAt!),
        expiresAt: iso(row.leaseExpiresAt!),
      })
    : null;
  if (
    (row.failureEnvelope === null) !== (row.failureHash === null)
  ) {
    throw new TypeError('Publication attempt failure identity is invalid');
  }
  const failureEnvelope = row.failureEnvelope === null
    ? null
    : decodePersistedPublicationFailure(row.failureEnvelope, row.failureHash!);
  return publicationAttemptDataSchemaV1.parse({
    attemptId: row.attemptId,
    releasePublicationId: row.releasePublicationId,
    reason: row.reason,
    initiatedByProfileId: row.initiatedByProfileId,
    status: row.status,
    generation: row.generation,
    workflowRunId: row.workflowRunId,
    lease: lease === null ? null : { schemaVersion: 1, data: lease },
    createdAt: iso(row.createdAt),
    startedAt: row.startedAt === null ? null : iso(row.startedAt),
    finishedAt: row.finishedAt === null ? null : iso(row.finishedAt),
    failure: failureEnvelope,
  });
}

function destinationFromRow(row: ObjectRow) {
  if (
    row.url === null
    || row.etag === null
    || row.contentType === null
  ) return null;
  return row.store === 'private'
    ? {
        store: 'private' as const,
        url: row.url,
        etag: row.etag,
        contentType: row.contentType,
      }
    : row.downloadUrl === null
      ? null
      : {
          store: 'public' as const,
          url: row.url,
          downloadUrl: row.downloadUrl,
          etag: row.etag,
          contentType: row.contentType,
        };
}

function objectDescriptor(row: ObjectRow) {
  if (row.kind === 'artifact') {
    return {
      kind: 'artifact' as const,
      sha256: row.sha256,
      byteLength: row.byteLength,
    };
  }
  if (
    row.assetId === null
    || row.blobId === null
    || row.sha256 === null
    || row.byteLength === null
    || row.width === null
    || row.height === null
    || row.blurDataUrl === null
  ) {
    throw new TypeError('Publication asset descriptor is incomplete');
  }
  return {
    kind: 'asset' as const,
    assetId: `asset_${row.assetId}`,
    normalizerVersion: row.normalizerVersion,
    blobId: row.blobId,
    sha256: row.sha256,
    mimeType: row.mimeType,
    width: row.width,
    height: row.height,
    byteLength: row.byteLength,
    blurDataURL: row.blurDataUrl,
  };
}

function mapObject(row: ObjectRow): PublicationObjectLedgerDataV2 {
  return publicationObjectLedgerDataSchemaV2.parse({
    objectId: row.objectId,
    releasePublicationId: row.releasePublicationId,
    ordinal: row.ordinal,
    buildPlanHash: row.buildPlanHash,
    objectInventoryHash: row.objectInventoryHash,
    owner: {
      packageRecordId: row.packageRecordId,
      packageId: row.packageId,
      version: row.version,
    },
    environment: row.environment,
    store: row.store,
    storeIdentity: row.storeIdentity,
    publicOrigin: row.publicOrigin,
    pathname: row.pathname,
    object: objectDescriptor(row),
    status: row.status,
    destination: destinationFromRow(row),
    createdAt: iso(row.createdAt),
    writtenAt: row.writtenAt === null ? null : iso(row.writtenAt),
    verifiedAt: row.verifiedAt === null ? null : iso(row.verifiedAt),
    updatedAt: iso(row.updatedAt),
  });
}

function exactFence(row: PublicationRow, fence: PublicationFence): boolean {
  return row.status === 'running'
    && row.releasePublicationId === fence.releasePublicationId
    && row.activeAttemptId === fence.attemptId
    && row.activeWorkflowRunId === fence.workflowRunId
    && row.leaseGeneration === fence.generation;
}

async function lockPublication(
  transaction: WorkshopDatabaseTransaction,
  releasePublicationId: string,
): Promise<PublicationRow | null> {
  const [row] = await transaction.select().from(workshopReleasePublications).where(eq(
    workshopReleasePublications.releasePublicationId,
    releasePublicationId,
  )).for('update');
  return row ?? null;
}

async function lockAttempt(
  transaction: WorkshopDatabaseTransaction,
  releasePublicationId: string,
  attemptId: string,
): Promise<AttemptRow | null> {
  const [row] = await transaction.select().from(workshopPublicationAttempts).where(and(
    eq(workshopPublicationAttempts.releasePublicationId, releasePublicationId),
    eq(workshopPublicationAttempts.attemptId, attemptId),
  )).for('update');
  return row ?? null;
}

function dispatchPreparation(
  publication: PublicationRow,
  attempt: AttemptRow | null,
): PublicationDispatchPreparation {
  if (
    attempt?.status === 'pending'
    && attempt.workflowRunId === null
    && publication.status !== 'succeeded'
  ) {
    return Object.freeze({
      status: 'ready',
      releasePublicationId: publication.releasePublicationId,
      attemptId: attempt.attemptId,
    });
  }
  return Object.freeze({ status: 'terminal' });
}

async function readStatus(
  transaction: WorkshopDatabaseTransaction,
  releasePublicationId: string,
): Promise<PublicationPersistenceResult<PublicationStatusRead>> {
  const [publication] = await transaction.select().from(
    workshopReleasePublications,
  ).where(eq(
    workshopReleasePublications.releasePublicationId,
    releasePublicationId,
  ));
  if (!publication) return failure('not_found');

  try {
    const plan = decodePersistedPublicationBuildPlan(
      publication.inputEnvelope,
      publication.inputHash,
    ).data;
    if (plan.configuration === 'legacy_unconfigured') {
      return success(Object.freeze({
        releasePublicationId,
        packageId: publication.packageId,
        version: publication.version,
        status: publication.status,
        executable: false,
        releaseId: null,
        attemptCount: 0,
        attempts: Object.freeze([]),
        createdAt: iso(publication.createdAt),
        updatedAt: iso(publication.updatedAt),
      }));
    }
    decodePlan(publication);
    const [[attemptTotal], attemptRows, [release], [leaseState]] = await Promise.all([
      transaction.select({ value: count() }).from(workshopPublicationAttempts).where(eq(
        workshopPublicationAttempts.releasePublicationId,
        releasePublicationId,
      )),
      transaction.select().from(workshopPublicationAttempts).where(eq(
        workshopPublicationAttempts.releasePublicationId,
        releasePublicationId,
      )).orderBy(desc(workshopPublicationAttempts.createdAt), desc(
        workshopPublicationAttempts.attemptId,
      )).limit(STATUS_ATTEMPT_LIMIT),
      transaction.select({ releaseId: workshopPackageReleases.releaseId }).from(
        workshopPackageReleases,
      ).where(eq(workshopPackageReleases.releasePublicationId, releasePublicationId)),
      transaction.select({
        expired: sql<boolean>`${workshopReleasePublications.leaseExpiresAt}
          is not null and ${workshopReleasePublications.leaseExpiresAt}
          <= statement_timestamp()`,
      }).from(workshopReleasePublications).where(eq(
        workshopReleasePublications.releasePublicationId,
        releasePublicationId,
      )),
    ]);
    const attempts = Object.freeze([...attemptRows].reverse().map(mapAttempt));
    return success(Object.freeze({
      releasePublicationId,
      packageId: publication.packageId,
      version: publication.version,
      status: publication.status,
      executable: publication.status === 'pending'
        || publication.status === 'failed'
        || (publication.status === 'running' && leaseState?.expired === true),
      releaseId: release?.releaseId ?? null,
      attemptCount: attemptTotal?.value ?? attempts.length,
      attempts,
      createdAt: iso(publication.createdAt),
      updatedAt: iso(publication.updatedAt),
    }));
  } catch {
    return failure('data_integrity');
  }
}

async function prepareWorkflowDispatch(
  transaction: WorkshopDatabaseTransaction,
  releasePublicationId: string,
): Promise<PublicationPersistenceResult<PublicationDispatchPreparation>> {
  const publication = await lockPublication(transaction, releasePublicationId);
  if (!publication) return failure('not_found');
  try {
    decodePlan(publication);
  } catch {
    return failure('data_integrity');
  }
  const [attempt] = await transaction.select().from(workshopPublicationAttempts).where(and(
    eq(workshopPublicationAttempts.releasePublicationId, releasePublicationId),
    eq(workshopPublicationAttempts.status, 'pending'),
  )).orderBy(desc(workshopPublicationAttempts.createdAt)).limit(1).for('update');
  return success(dispatchPreparation(publication, attempt ?? null));
}

async function registerManualRetry(
  transaction: WorkshopDatabaseTransaction,
  record: RegisterManualPublicationRetryRecord,
): Promise<PublicationPersistenceResult<RegisterManualPublicationRetryResult>> {
  const publication = await lockPublication(transaction, record.releasePublicationId);
  if (!publication) return failure('not_found');
  try {
    decodePlan(publication);
  } catch {
    return failure('data_integrity');
  }

  const [globallyExisting] = await transaction.select().from(
    workshopPublicationAttempts,
  ).where(eq(
    workshopPublicationAttempts.attemptId,
    record.attemptId,
  )).for('update');
  if (globallyExisting && (
    globallyExisting.releasePublicationId !== record.releasePublicationId
    || globallyExisting.reason !== 'manual_retry'
    || globallyExisting.initiatedByProfileId !== record.initiatedByProfileId
  )) return failure('state_conflict');

  const existing = globallyExisting ?? await lockAttempt(
    transaction, record.releasePublicationId, record.attemptId,
  );
  if (existing) {
    if (
      existing.reason !== 'manual_retry'
      || existing.initiatedByProfileId !== record.initiatedByProfileId
    ) return failure('state_conflict');
    return success(Object.freeze({
      changed: false,
      preparation: dispatchPreparation(publication, existing),
    }));
  }
  if (!['pending', 'failed', 'running'].includes(publication.status)) {
    return failure('state_conflict');
  }
  const [active] = await transaction.select().from(workshopPublicationAttempts).where(and(
    eq(workshopPublicationAttempts.releasePublicationId, record.releasePublicationId),
    inArray(workshopPublicationAttempts.status, ['pending', 'running']),
  )).limit(1).for('update');
  if (active) {
    const activeFailureEnvelope = publicationFailureCodec.encode(
      active.status === 'running'
        ? publicationAttemptLeaseExpiredFailureV1
        : publicationAttemptSupersededFailureV1,
    );
    const activeFailureHash = canonicalHash(activeFailureEnvelope);
    if (active.status === 'running') {
      const [expired] = await transaction.select({
        attemptId: workshopPublicationAttempts.attemptId,
      }).from(workshopPublicationAttempts).where(and(
        eq(workshopPublicationAttempts.attemptId, active.attemptId),
        sql`${workshopPublicationAttempts.leaseExpiresAt} <= statement_timestamp()`,
      )).limit(1);
      if (!expired || !exactFence(publication, {
        releasePublicationId: active.releasePublicationId,
        attemptId: active.attemptId,
        generation: active.generation!,
        workflowRunId: active.workflowRunId!,
      })) return failure('state_conflict');
      const [released] = await transaction.update(workshopReleasePublications).set({
        status: 'failed',
        activeAttemptId: null,
        activeWorkflowRunId: null,
        leaseAcquiredAt: null,
        leaseRenewedAt: null,
        leaseExpiresAt: null,
        updatedAt: sql`statement_timestamp()`,
      }).where(and(
        eq(workshopReleasePublications.releasePublicationId, record.releasePublicationId),
        eq(workshopReleasePublications.status, 'running'),
        eq(workshopReleasePublications.activeAttemptId, active.attemptId),
        eq(workshopReleasePublications.activeWorkflowRunId, active.workflowRunId!),
        eq(workshopReleasePublications.leaseGeneration, active.generation!),
        sql`${workshopReleasePublications.leaseExpiresAt} <= statement_timestamp()`,
      )).returning({ releasePublicationId: workshopReleasePublications.releasePublicationId });
      if (!released) return failure('state_conflict');
      const [workflowUpdated] = await transaction.update(
        workshopPackageVersionWorkflows,
      ).set({
        status: 'publish_failed',
        updatedAt: sql`statement_timestamp()`,
      }).where(and(
        eq(workshopPackageVersionWorkflows.packageRecordId, publication.packageRecordId),
        eq(workshopPackageVersionWorkflows.workItemId, publication.workItemId),
        eq(workshopPackageVersionWorkflows.status, 'publishing'),
      )).returning({ workItemId: workshopPackageVersionWorkflows.workItemId });
      if (!workflowUpdated) {
        throw new Error('Workshop publication takeover lost its workflow transition');
      }
    }
    const [terminated] = await transaction.update(workshopPublicationAttempts).set({
      status: 'failed',
      failureEnvelope: activeFailureEnvelope,
      failureHash: activeFailureHash,
      finishedAt: sql`statement_timestamp()`,
      updatedAt: sql`statement_timestamp()`,
    }).where(and(
      eq(workshopPublicationAttempts.attemptId, active.attemptId),
      eq(workshopPublicationAttempts.status, active.status),
    )).returning({ attemptId: workshopPublicationAttempts.attemptId });
    if (!terminated) {
      throw new Error('Workshop publication retry lost its locked attempt');
    }
  }

  const [inserted] = await transaction.insert(workshopPublicationAttempts).values({
    attemptId: record.attemptId,
    releasePublicationId: record.releasePublicationId,
    reason: 'manual_retry',
    initiatedByProfileId: record.initiatedByProfileId,
    status: 'pending',
    createdAt: sql`statement_timestamp()`,
    updatedAt: sql`statement_timestamp()`,
  }).returning();
  if (!inserted) return failure('infrastructure');
  return success(Object.freeze({
    changed: true,
    preparation: dispatchPreparation(publication, inserted),
  }));
}

async function recordWorkflowStarted(
  transaction: WorkshopDatabaseTransaction,
  record: Readonly<{
    releasePublicationId: string;
    attemptId: string;
    workflowRunId: string;
    recordedAt: string;
  }>,
) {
  const publication = await lockPublication(transaction, record.releasePublicationId);
  if (!publication) return failure('not_found');
  const attempt = await lockAttempt(transaction, record.releasePublicationId, record.attemptId);
  if (!attempt) return failure('not_found');
  if (attempt.status !== 'pending') {
    return attempt.workflowRunId === record.workflowRunId
      ? success(Object.freeze({ changed: false }))
      : failure('fence_lost');
  }
  if (attempt.workflowRunId !== null) {
    return attempt.workflowRunId === record.workflowRunId
      ? success(Object.freeze({ changed: false }))
      : failure('fence_lost');
  }
  const [updated] = await transaction.update(workshopPublicationAttempts).set({
    workflowRunId: record.workflowRunId,
    updatedAt: sql`statement_timestamp()`,
  }).where(and(
    eq(workshopPublicationAttempts.attemptId, record.attemptId),
    eq(workshopPublicationAttempts.status, 'pending'),
    isNull(workshopPublicationAttempts.workflowRunId),
  )).returning({ attemptId: workshopPublicationAttempts.attemptId });
  return updated
    ? success(Object.freeze({ changed: true }))
    : failure('fence_lost');
}

async function recordStartFailure(
  transaction: WorkshopDatabaseTransaction,
  record: Omit<RecordPublicationFailureRecord, 'generation' | 'workflowRunId'>,
) {
  const publication = await lockPublication(transaction, record.releasePublicationId);
  if (!publication) return failure('not_found');
  const attempt = await lockAttempt(transaction, record.releasePublicationId, record.attemptId);
  if (!attempt) return failure('not_found');
  const envelope = publicationFailureCodec.encode(record.failure);
  const failureHash = canonicalHash(envelope);
  if (attempt.status === 'failed') {
    return canonicalEqual(attempt.failureEnvelope, envelope)
      ? success(Object.freeze({ changed: false }))
      : failure('state_conflict');
  }
  if (attempt.status !== 'pending' || attempt.workflowRunId !== null) {
    return failure('fence_lost');
  }
  const [updated] = await transaction.update(workshopPublicationAttempts).set({
    status: 'failed',
    failureEnvelope: envelope,
    failureHash,
    finishedAt: sql`statement_timestamp()`,
    updatedAt: sql`statement_timestamp()`,
  }).where(and(
    eq(workshopPublicationAttempts.attemptId, record.attemptId),
    eq(workshopPublicationAttempts.status, 'pending'),
    isNull(workshopPublicationAttempts.workflowRunId),
  )).returning({ attemptId: workshopPublicationAttempts.attemptId });
  return updated
    ? success(Object.freeze({ changed: true }))
    : failure('fence_lost');
}

async function claimAttempt(
  transaction: WorkshopDatabaseTransaction,
  record: Readonly<{
    releasePublicationId: string;
    attemptId: string;
    workflowRunId: string;
  }>,
): Promise<PublicationPersistenceResult<ClaimPublicationAttemptResult>> {
  const publication = await lockPublication(transaction, record.releasePublicationId);
  if (!publication) return failure('not_found');
  if (publication.status === 'succeeded') {
    return success(Object.freeze({
      status: 'terminal',
      publicationStatus: 'succeeded',
    }));
  }
  let attempt = await lockAttempt(transaction, record.releasePublicationId, record.attemptId);
  if (!attempt) return failure('not_found');
  if (attempt.status === 'running') {
    if (
      exactFence(publication, {
        releasePublicationId: record.releasePublicationId,
        attemptId: record.attemptId,
        generation: attempt.generation!,
        workflowRunId: record.workflowRunId,
      })
      && attempt.workflowRunId === record.workflowRunId
    ) {
      const [workflow] = await transaction.select({
        status: workshopPackageVersionWorkflows.status,
      }).from(workshopPackageVersionWorkflows).where(and(
        eq(workshopPackageVersionWorkflows.packageRecordId, publication.packageRecordId),
        eq(workshopPackageVersionWorkflows.workItemId, publication.workItemId),
      ));
      if (workflow?.status !== 'publishing') return failure('data_integrity');
      return success(Object.freeze({ status: 'acquired', lease: mapAttempt(attempt).lease!.data }));
    }
    return failure('fence_lost');
  }
  if (attempt.status !== 'pending') return failure('fence_lost');
  if (attempt.workflowRunId === null) {
    const [registered] = await transaction.update(workshopPublicationAttempts).set({
      workflowRunId: record.workflowRunId,
      updatedAt: sql`statement_timestamp()`,
    }).where(and(
      eq(workshopPublicationAttempts.attemptId, record.attemptId),
      eq(workshopPublicationAttempts.status, 'pending'),
      isNull(workshopPublicationAttempts.workflowRunId),
    )).returning();
    if (!registered) return failure('fence_lost');
    attempt = registered;
  }
  if (
    attempt.workflowRunId !== record.workflowRunId
    || !['pending', 'failed'].includes(publication.status)
    || publication.activeAttemptId !== null
  ) return failure('fence_lost');
  // Decode only after the real Workflow run is registered. A corrupt frozen
  // plan can then be terminally recorded against an exact run without ever
  // acquiring a generation.
  try {
    decodePlan(publication);
  } catch {
    return failure('data_integrity');
  }

  const generation = publication.leaseGeneration + 1;
  const [claimedAttempt] = await transaction.update(workshopPublicationAttempts).set({
    status: 'running',
    workflowRunId: record.workflowRunId,
    generation,
    leaseAcquiredAt: sql`statement_timestamp()`,
    leaseRenewedAt: sql`statement_timestamp()`,
    leaseExpiresAt: sql`statement_timestamp() + interval '10 minutes'`,
    startedAt: sql`statement_timestamp()`,
    updatedAt: sql`statement_timestamp()`,
  }).where(and(
    eq(workshopPublicationAttempts.attemptId, record.attemptId),
    eq(workshopPublicationAttempts.status, 'pending'),
  )).returning();
  if (!claimedAttempt) return failure('fence_lost');
  const [claimedPublication] = await transaction.update(workshopReleasePublications).set({
    status: 'running',
    leaseGeneration: generation,
    activeAttemptId: record.attemptId,
    activeWorkflowRunId: record.workflowRunId,
    // Copy exact PostgreSQL timestamptz values. A JavaScript Date round-trip
    // truncates microseconds and would split the publication/attempt fence.
    leaseAcquiredAt: sql`(
      select ${workshopPublicationAttempts.leaseAcquiredAt}
      from ${workshopPublicationAttempts}
      where ${workshopPublicationAttempts.attemptId} = ${record.attemptId}
    )`,
    leaseRenewedAt: sql`(
      select ${workshopPublicationAttempts.leaseRenewedAt}
      from ${workshopPublicationAttempts}
      where ${workshopPublicationAttempts.attemptId} = ${record.attemptId}
    )`,
    leaseExpiresAt: sql`(
      select ${workshopPublicationAttempts.leaseExpiresAt}
      from ${workshopPublicationAttempts}
      where ${workshopPublicationAttempts.attemptId} = ${record.attemptId}
    )`,
    updatedAt: sql`statement_timestamp()`,
  }).where(and(
    eq(workshopReleasePublications.releasePublicationId, record.releasePublicationId),
    inArray(workshopReleasePublications.status, ['pending', 'failed']),
    eq(workshopReleasePublications.leaseGeneration, publication.leaseGeneration),
    isNull(workshopReleasePublications.activeAttemptId),
  )).returning();
  if (!claimedPublication) return failure('fence_lost');
  const [workflowUpdated] = await transaction.update(
    workshopPackageVersionWorkflows,
  ).set({
    status: 'publishing',
    updatedAt: sql`statement_timestamp()`,
  }).where(and(
    eq(workshopPackageVersionWorkflows.packageRecordId, publication.packageRecordId),
    eq(workshopPackageVersionWorkflows.workItemId, publication.workItemId),
    eq(
      workshopPackageVersionWorkflows.status,
      publication.status === 'pending' ? 'approved' : 'publish_failed',
    ),
  )).returning({ workItemId: workshopPackageVersionWorkflows.workItemId });
  if (!workflowUpdated) {
    throw new Error('Workshop publication claim lost its workflow transition');
  }
  return success(Object.freeze({
    status: 'acquired',
    lease: mapAttempt(claimedAttempt).lease!.data,
  }));
}

async function renewLease(
  transaction: WorkshopDatabaseTransaction,
  fence: PublicationFence,
) {
  const publication = await lockPublication(transaction, fence.releasePublicationId);
  if (!publication) return failure('not_found');
  if (!exactFence(publication, fence)) return failure('fence_lost');
  const attempt = await lockAttempt(transaction, fence.releasePublicationId, fence.attemptId);
  if (
    !attempt
    || attempt.status !== 'running'
    || attempt.generation !== fence.generation
    || attempt.workflowRunId !== fence.workflowRunId
  ) return failure('fence_lost');
  const [renewedAttempt] = await transaction.update(workshopPublicationAttempts).set({
    leaseRenewedAt: sql`statement_timestamp()`,
    leaseExpiresAt: sql`statement_timestamp() + interval '10 minutes'`,
    updatedAt: sql`statement_timestamp()`,
  }).where(and(
    eq(workshopPublicationAttempts.attemptId, fence.attemptId),
    eq(workshopPublicationAttempts.status, 'running'),
    eq(workshopPublicationAttempts.generation, fence.generation),
    eq(workshopPublicationAttempts.workflowRunId, fence.workflowRunId),
  )).returning();
  if (!renewedAttempt) return failure('fence_lost');
  const [renewedPublication] = await transaction.update(workshopReleasePublications).set({
    leaseRenewedAt: sql`(
      select ${workshopPublicationAttempts.leaseRenewedAt}
      from ${workshopPublicationAttempts}
      where ${workshopPublicationAttempts.attemptId} = ${fence.attemptId}
    )`,
    leaseExpiresAt: sql`(
      select ${workshopPublicationAttempts.leaseExpiresAt}
      from ${workshopPublicationAttempts}
      where ${workshopPublicationAttempts.attemptId} = ${fence.attemptId}
    )`,
    updatedAt: sql`statement_timestamp()`,
  }).where(and(
    eq(workshopReleasePublications.releasePublicationId, fence.releasePublicationId),
    eq(workshopReleasePublications.status, 'running'),
    eq(workshopReleasePublications.activeAttemptId, fence.attemptId),
    eq(workshopReleasePublications.activeWorkflowRunId, fence.workflowRunId),
    eq(workshopReleasePublications.leaseGeneration, fence.generation),
  )).returning({ releasePublicationId: workshopReleasePublications.releasePublicationId });
  return renewedPublication
    ? success(mapAttempt(renewedAttempt).lease!.data)
    : failure('fence_lost');
}

async function hasLiveFence(
  transaction: WorkshopDatabaseTransaction,
  fence: PublicationFence,
): Promise<boolean> {
  const [row] = await transaction.select({
    releasePublicationId: workshopReleasePublications.releasePublicationId,
  }).from(workshopReleasePublications).where(and(
    eq(workshopReleasePublications.releasePublicationId, fence.releasePublicationId),
    eq(workshopReleasePublications.status, 'running'),
    eq(workshopReleasePublications.activeAttemptId, fence.attemptId),
    eq(workshopReleasePublications.activeWorkflowRunId, fence.workflowRunId),
    eq(workshopReleasePublications.leaseGeneration, fence.generation),
    sql`${workshopReleasePublications.leaseExpiresAt} > statement_timestamp()`,
  )).limit(1);
  return row !== undefined;
}

function metadataFromSource(source: ValidationSnapshotDataV1['assetSources'][string]) {
  return normalizedPrivateImageMetadataSchemaV1.parse({
    normalizerVersion: source.normalizerVersion,
    blobId: source.blobId,
    sha256: source.sha256,
    mimeType: source.mimeType,
    width: source.width,
    height: source.height,
    byteLength: source.byteLength,
  });
}

function sameMetadata(
  expected: NormalizedPrivateImageMetadataV1,
  actual: Readonly<{
    normalizerVersion: string;
    blobId: string;
    sha256: string;
    mimeType: string;
    width: number;
    height: number;
    byteLength: number;
  }>,
): boolean {
  return expected.normalizerVersion === actual.normalizerVersion
    && expected.blobId === actual.blobId
    && expected.sha256 === actual.sha256
    && expected.mimeType === actual.mimeType
    && expected.width === actual.width
    && expected.height === actual.height
    && expected.byteLength === actual.byteLength;
}

function currentMetadata(
  actual: Readonly<{
    normalizerVersion: string;
    blobId: string;
    sha256: string;
    mimeType: string;
    width: number;
    height: number;
    byteLength: number;
    blurDataUrl: string;
  }>,
): NormalizedPrivateImageMetadata {
  return normalizedPrivateImageMetadataSchemaV2.parse({
    ...actual,
    blurDataURL: actual.blurDataUrl,
  });
}

async function resolveAssetSource(
  transaction: WorkshopDatabaseTransaction,
  snapshot: ValidationSnapshotDataV1,
  assetId: string,
): Promise<PublicationResolvedAssetSource | null> {
  const frozen = snapshot.assetSources[assetId];
  if (!frozen) return null;
  const metadata = metadataFromSource(frozen);
  if (frozen.kind === 'draft_private') {
    const [row] = await transaction.select({
      packageRecordId: workshopPrivateImageObjects.packageRecordId,
      privateObjectId: workshopPrivateImageObjects.privateObjectId,
      environment: workshopPrivateImageObjects.environment,
      state: workshopPrivateImageObjects.state,
      pathname: workshopPrivateImageObjects.pathname,
      etag: workshopPrivateImageObjects.etag,
      normalizerVersion: workshopPrivateImageObjects.normalizerVersion,
      blobId: workshopPrivateImageObjects.blobId,
      sha256: workshopPrivateImageObjects.sha256,
      mimeType: workshopPrivateImageObjects.mimeType,
      width: workshopPrivateImageObjects.width,
      height: workshopPrivateImageObjects.height,
      byteLength: workshopPrivateImageObjects.byteLength,
      blurDataUrl: workshopPrivateImageObjects.blurDataUrl,
    }).from(workshopPrivateImageObjects).where(and(
      eq(workshopPrivateImageObjects.privateObjectId, frozen.privateObjectId),
      eq(workshopPrivateImageObjects.packageRecordId, snapshot.packageRecordId),
    ));
    if (
      !row
      || row.state !== 'active'
      || row.etag === null
      || row.environment !== frozen.environment
      || !sameMetadata(metadata, row)
    ) return null;
    return Object.freeze({
      assetId,
      sourceKind: 'draft_private',
      environment: row.environment,
      access: 'private',
      pathname: row.pathname as ServerOwnedBlobPathname,
      etag: row.etag,
      metadata: currentMetadata(row),
    });
  }

  const [row] = await transaction.select({
    releaseId: workshopPackageReleaseAssets.releaseId,
    packageRecordId: workshopPackageReleaseAssets.packageRecordId,
    assetRecordId: workshopPackageReleaseAssets.assetId,
    pathname: workshopPackageReleaseAssets.pathname,
    etag: workshopPackageReleaseAssets.etag,
    normalizerVersion: workshopPackageReleaseAssets.normalizerVersion,
    blobId: workshopPackageReleaseAssets.blobId,
    sha256: workshopPackageReleaseAssets.sha256,
    mimeType: workshopPackageReleaseAssets.mimeType,
    width: workshopPackageReleaseAssets.width,
    height: workshopPackageReleaseAssets.height,
    byteLength: workshopPackageReleaseAssets.byteLength,
    blurDataUrl: workshopPackageReleaseAssets.blurDataUrl,
    environment: workshopPackageReleases.environment,
  }).from(workshopPackageReleaseAssets).innerJoin(
    workshopPackageReleases,
    and(
      eq(workshopPackageReleases.releaseId, workshopPackageReleaseAssets.releaseId),
      eq(
        workshopPackageReleases.packageRecordId,
        workshopPackageReleaseAssets.packageRecordId,
      ),
    ),
  ).where(and(
    eq(workshopPackageReleaseAssets.releaseId, frozen.releaseId),
    eq(workshopPackageReleaseAssets.packageRecordId, snapshot.packageRecordId),
    eq(workshopPackageReleaseAssets.assetId, assetId.slice('asset_'.length)),
  ));
  if (
    !row
    || row.releaseId !== frozen.releaseId
    || `asset_${row.assetRecordId}` !== frozen.assetId
    || row.environment !== frozen.environment
    || !sameMetadata(metadata, row)
  ) return null;
  return Object.freeze({
    assetId,
    sourceKind: 'inherited_release',
    environment: row.environment,
    access: 'public',
    pathname: row.pathname as ServerOwnedBlobPathname,
    etag: row.etag,
    metadata: currentMetadata(row),
  });
}

async function readPlanning(
  transaction: WorkshopDatabaseTransaction,
  fence: PublicationFence,
): Promise<PublicationPersistenceResult<PublicationPlanningRead>> {
  const publication = await lockPublication(transaction, fence.releasePublicationId);
  if (!publication) return failure('not_found');
  if (!exactFence(publication, fence) || !await hasLiveFence(transaction, fence)) {
    return failure('fence_lost');
  }
  try {
    const buildPlan = decodePlanEnvelope(publication);
    const [[submission], [snapshot]] = await Promise.all([
      transaction.select().from(workshopSubmissions).where(eq(
        workshopSubmissions.submissionId,
        publication.submissionId,
      )),
      transaction.select().from(workshopValidationSnapshots).where(eq(
        workshopValidationSnapshots.snapshotId,
        publication.snapshotId,
      )),
    ]);
    if (
      !submission
      || !snapshot
      || submission.contentHash !== publication.contentHash
      || snapshot.snapshotHash !== publication.snapshotHash
    ) return failure('data_integrity');
    const submissionIdentity = publicationCanonicalIdentity(submission.contentEnvelope);
    if (
      submission.contentHash !== submissionIdentity.sha256
      || submission.payloadBytes !== submissionIdentity.payloadBytes
    ) return failure('data_integrity');
    const submissionContent = submissionContentCodec.decode(
      submission.contentEnvelope,
    ).data;
    const validationSnapshot = decodeValidationSnapshot(
      snapshot.contentEnvelope,
      {
        snapshotHash: snapshot.snapshotHash,
        payloadBytes: snapshot.payloadBytes,
      },
    ).envelope.data;
    const approvalCatalog = trustedCatalogSnapshotCodec.decode(
      buildPlan.data.approvalCatalog,
    ).data;
    if (
      submissionContent.package.id !== publication.packageId
      || submissionContent.package.version !== publication.version
      || validationSnapshot.packageRecordId !== publication.packageRecordId
      || validationSnapshot.packageId !== publication.packageId
      || validationSnapshot.workItemId !== publication.workItemId
    ) return failure('data_integrity');

    const assetIds = Object.keys(submissionContent.assets).sort();
    const assets: PublicationResolvedAssetSource[] = [];
    for (const assetId of assetIds) {
      const source = await resolveAssetSource(transaction, validationSnapshot, assetId);
      if (!source || source.metadata.blobId !== submissionContent.assets[assetId]?.blobId) {
        return failure('data_integrity');
      }
      assets.push(source);
    }
    return success(Object.freeze({
      buildPlan,
      submissionContent: Object.freeze({
        data: submissionContent,
        envelope: submission.contentEnvelope,
        hash: submission.contentHash,
        payloadBytes: submission.payloadBytes,
      }),
      trustedCatalog: approvalCatalog,
      assets: Object.freeze(assets),
    }));
  } catch {
    return failure('data_integrity');
  }
}

function samePlannedObject(
  existing: PublicationObjectLedgerDataV2,
  planned: Readonly<{
    ordinal: number;
    pathname: string;
    object: PublicationObjectLedgerDataV2['object'];
  }>,
): boolean {
  return existing.ordinal === planned.ordinal
    && existing.pathname === planned.pathname
    && canonicalEqual(existing.object, planned.object);
}

async function planObjects(
  transaction: WorkshopDatabaseTransaction,
  record: Readonly<{
    fence: PublicationFence;
    objectInventoryHash: string;
    objects: readonly Readonly<{
      objectId: string;
      ordinal: number;
      pathname: ServerOwnedBlobPathname;
      object: PublicationObjectLedgerDataV2['object'];
    }>[];
    plannedAt: string;
  }>,
): Promise<PublicationPersistenceResult<PublicationObjectPlanResult>> {
  const publication = await lockPublication(
    transaction,
    record.fence.releasePublicationId,
  );
  if (!publication) return failure('not_found');
  if (
    !exactFence(publication, record.fence)
    || !await hasLiveFence(transaction, record.fence)
  ) return failure('fence_lost');
  let plan;
  try {
    plan = decodePlan(publication);
  } catch {
    return failure('data_integrity');
  }

  const existingRows = await transaction.select().from(
    workshopReleasePublicationObjects,
  ).where(eq(
    workshopReleasePublicationObjects.releasePublicationId,
    publication.releasePublicationId,
  )).orderBy(asc(workshopReleasePublicationObjects.ordinal)).for('update');
  if (publication.objectPlanSealedAt !== null) {
    try {
      const objects = Object.freeze(existingRows.map(mapObject));
      if (
        publication.objectPlanHash !== record.objectInventoryHash
        || publication.objectPlanCount !== record.objects.length
        || objects.length !== record.objects.length
        || objects.some((object, index) => !samePlannedObject(object, record.objects[index]!))
      ) return failure('object_conflict');
      return success(Object.freeze({
        objectInventoryHash: record.objectInventoryHash,
        objects,
      }));
    } catch {
      return failure('data_integrity');
    }
  }
  if (existingRows.length !== 0 || record.objects.length === 0) {
    return failure('state_conflict');
  }

  for (const object of record.objects) {
    const descriptor = object.object;
    await transaction.insert(workshopReleasePublicationObjects).values({
      objectId: object.objectId,
      releasePublicationId: publication.releasePublicationId,
      ordinal: object.ordinal,
      buildPlanHash: publication.inputHash,
      objectInventoryHash: record.objectInventoryHash,
      packageRecordId: publication.packageRecordId,
      packageId: publication.packageId,
      version: publication.version,
      kind: descriptor.kind,
      assetId: descriptor.kind === 'asset'
        ? descriptor.assetId.slice('asset_'.length)
        : null,
      environment: plan.environment,
      store: descriptor.kind === 'artifact' ? 'private' : 'public',
      storeIdentity: descriptor.kind === 'artifact'
        ? privateStoreIdentityForEnvironment(plan.environment)
        : plan.publicStoreIdentity,
      publicOrigin: plan.publicOrigin,
      pathname: publicationObjectPathnameSchema.parse(object.pathname),
      blobId: descriptor.kind === 'asset' ? descriptor.blobId : null,
      sha256: descriptor.sha256,
      byteLength: descriptor.byteLength,
      normalizerVersion: descriptor.kind === 'asset'
        ? descriptor.normalizerVersion
        : null,
      mimeType: descriptor.kind === 'asset'
        ? descriptor.mimeType
        : 'application/octet-stream',
      width: descriptor.kind === 'asset' ? descriptor.width : null,
      height: descriptor.kind === 'asset' ? descriptor.height : null,
      blurDataUrl: descriptor.kind === 'asset'
        ? descriptor.blurDataURL
        : null,
      status: 'planned',
      updatedByAttemptId: record.fence.attemptId,
      updatedByGeneration: record.fence.generation,
      updatedByWorkflowRunId: record.fence.workflowRunId,
      createdAt: sql`statement_timestamp()`,
      updatedAt: sql`statement_timestamp()`,
    });
  }
  const [sealed] = await transaction.update(workshopReleasePublications).set({
    objectPlanCount: record.objects.length,
    objectPlanHash: record.objectInventoryHash,
    objectPlanSealedAt: sql`statement_timestamp()`,
    updatedAt: sql`statement_timestamp()`,
  }).where(and(
    eq(workshopReleasePublications.releasePublicationId, publication.releasePublicationId),
    isNull(workshopReleasePublications.objectPlanSealedAt),
  )).returning({ releasePublicationId: workshopReleasePublications.releasePublicationId });
  if (!sealed) return failure('fence_lost');
  const rows = await transaction.select().from(workshopReleasePublicationObjects).where(eq(
    workshopReleasePublicationObjects.releasePublicationId,
    publication.releasePublicationId,
  )).orderBy(asc(workshopReleasePublicationObjects.ordinal));
  try {
    return success(Object.freeze({
      objectInventoryHash: record.objectInventoryHash,
      objects: Object.freeze(rows.map(mapObject)),
    }));
  } catch {
    return failure('data_integrity');
  }
}

async function listAssetTasks(
  transaction: WorkshopDatabaseTransaction,
  fence: PublicationFence,
): Promise<PublicationPersistenceResult<readonly PublicationAssetTask[]>> {
  const planning = await readPlanning(transaction, fence);
  if (!planning.ok) return planning;
  const rows = await transaction.select().from(workshopReleasePublicationObjects).where(and(
    eq(workshopReleasePublicationObjects.releasePublicationId, fence.releasePublicationId),
    eq(workshopReleasePublicationObjects.kind, 'asset'),
  )).orderBy(asc(workshopReleasePublicationObjects.ordinal));
  try {
    const sourceByAssetId = new Map(planning.value.assets.map((source) => [
      source.assetId,
      source,
    ]));
    const tasks = rows.map((row) => {
      const ledger = mapObject(row);
      if (ledger.object.kind !== 'asset') throw new TypeError('Expected asset ledger');
      const source = sourceByAssetId.get(ledger.object.assetId);
      if (!source || !sameMetadata(source.metadata, ledger.object)) {
        throw new TypeError('Publication asset source drifted from its sealed ledger');
      }
      return Object.freeze({ ledger, source }) as PublicationAssetTask;
    });
    if (tasks.length !== planning.value.assets.length) return failure('data_integrity');
    return success(Object.freeze(tasks));
  } catch {
    return failure('data_integrity');
  }
}

async function lockObject(
  transaction: WorkshopDatabaseTransaction,
  fence: PublicationFence,
  objectId: string,
): Promise<ObjectRow | null> {
  const [row] = await transaction.select().from(
    workshopReleasePublicationObjects,
  ).where(and(
    eq(workshopReleasePublicationObjects.releasePublicationId, fence.releasePublicationId),
    eq(workshopReleasePublicationObjects.objectId, objectId),
  )).for('update');
  return row ?? null;
}

async function requireSealedLivePublication(
  transaction: WorkshopDatabaseTransaction,
  fence: PublicationFence,
): Promise<PublicationPersistenceResult<PublicationRow>> {
  const publication = await lockPublication(transaction, fence.releasePublicationId);
  if (!publication) return failure('not_found');
  if (
    !exactFence(publication, fence)
    || publication.objectPlanSealedAt === null
    || publication.objectPlanHash === null
    || !await hasLiveFence(transaction, fence)
  ) return failure('fence_lost');
  return success(publication);
}

function sameDestination(
  row: ObjectRow,
  destination: PublicationObjectWriteRecord['destination'],
): boolean {
  return row.url === destination.url
    && row.downloadUrl === (
      destination.store === 'public' ? destination.downloadUrl : null
    )
    && row.etag === destination.etag
    && row.contentType === destination.contentType;
}

function expectedDestinationMatches(
  row: ObjectRow,
  destination: PublicationObjectWriteRecord['destination'],
): boolean {
  try {
    const ledger = mapObject({
      ...row,
      status: 'written',
      store: destination.store,
      url: destination.url,
      downloadUrl: destination.store === 'public' ? destination.downloadUrl : null,
      etag: destination.etag,
      contentType: destination.contentType,
      writtenAt: row.writtenAt ?? row.updatedAt,
      verifiedAt: null,
    });
    return ledger.destination !== null
      && ledger.destination.store === row.store
      && (
        row.store === 'private'
        || ledger.destination.url === publicationObjectUrl(row.publicOrigin, row.pathname)
      );
  } catch {
    return false;
  }
}

async function recordObjectWritten(
  transaction: WorkshopDatabaseTransaction,
  record: PublicationObjectWriteRecord,
): Promise<PublicationPersistenceResult<PublicationObjectLedgerDataV2>> {
  const publication = await requireSealedLivePublication(transaction, record.fence);
  if (!publication.ok) return publication;
  const row = await lockObject(transaction, record.fence, record.objectId);
  if (!row) return failure('not_found');
  if (
    row.objectInventoryHash !== publication.value.objectPlanHash
    || row.buildPlanHash !== publication.value.inputHash
    || !expectedDestinationMatches(row, record.destination)
  ) return failure('object_conflict');
  if (row.status !== 'planned') {
    if (!sameDestination(row, record.destination)) return failure('object_conflict');
    try {
      return success(mapObject(row));
    } catch {
      return failure('data_integrity');
    }
  }
  if (row.sha256 === null || row.byteLength === null) return failure('data_integrity');
  const [updated] = await transaction.update(workshopReleasePublicationObjects).set({
    status: 'written',
    url: record.destination.url,
    downloadUrl: record.destination.store === 'public'
      ? record.destination.downloadUrl
      : null,
    etag: record.destination.etag,
    contentType: record.destination.contentType,
    writtenAt: sql`statement_timestamp()`,
    updatedByAttemptId: record.fence.attemptId,
    updatedByGeneration: record.fence.generation,
    updatedByWorkflowRunId: record.fence.workflowRunId,
    updatedAt: sql`statement_timestamp()`,
  }).where(and(
    eq(workshopReleasePublicationObjects.objectId, record.objectId),
    eq(workshopReleasePublicationObjects.status, 'planned'),
    eq(
      workshopReleasePublicationObjects.objectInventoryHash,
      publication.value.objectPlanHash!,
    ),
  )).returning();
  if (!updated) return failure('fence_lost');
  try {
    return success(mapObject(updated));
  } catch {
    return failure('data_integrity');
  }
}

async function recordObjectVerified(
  transaction: WorkshopDatabaseTransaction,
  record: PublicationObjectVerificationRecord,
): Promise<PublicationPersistenceResult<PublicationObjectLedgerDataV2>> {
  const publication = await requireSealedLivePublication(transaction, record.fence);
  if (!publication.ok) return publication;
  const row = await lockObject(transaction, record.fence, record.objectId);
  if (!row) return failure('not_found');
  if (
    row.objectInventoryHash !== publication.value.objectPlanHash
    || row.buildPlanHash !== publication.value.inputHash
    || !sameDestination(row, record.destination)
  ) return failure('object_conflict');
  if (row.status === 'verified') {
    try {
      return success(mapObject(row));
    } catch {
      return failure('data_integrity');
    }
  }
  if (row.status !== 'written') return failure('state_conflict');
  const [updated] = await transaction.update(workshopReleasePublicationObjects).set({
    status: 'verified',
    verifiedAt: sql`statement_timestamp()`,
    updatedByAttemptId: record.fence.attemptId,
    updatedByGeneration: record.fence.generation,
    updatedByWorkflowRunId: record.fence.workflowRunId,
    updatedAt: sql`statement_timestamp()`,
  }).where(and(
    eq(workshopReleasePublicationObjects.objectId, record.objectId),
    eq(workshopReleasePublicationObjects.status, 'written'),
    eq(workshopReleasePublicationObjects.etag, record.destination.etag),
  )).returning();
  if (!updated) return failure('fence_lost');
  try {
    return success(mapObject(updated));
  } catch {
    return failure('data_integrity');
  }
}

function decodeBuildEnvelope(
  row: typeof workshopPublicationBuilds.$inferSelect,
): VerifiedPublicationEnvelope<PublicationBuildDataV1> {
  const build = decodePersistedPublicationBuild(row.buildEnvelope, row.buildHash).data;
  if (
    build.buildId !== row.buildId
    || build.releasePublicationId !== row.releasePublicationId
    || build.attemptId !== row.attemptId
    || build.generation !== row.generation
    || build.artifactObjectId !== row.artifactObjectId
    || build.buildPlanHash !== row.buildPlanHash
    || build.buildProfileHash !== row.buildProfileHash
    || build.objectInventoryHash !== row.objectInventoryHash
    || build.builtAt !== iso(row.builtAt)
  ) throw new TypeError('Publication build relational identity is invalid');
  return Object.freeze({
    data: build,
    envelope: row.buildEnvelope,
    hash: row.buildHash,
  });
}

async function readArtifactBuild(
  transaction: WorkshopDatabaseTransaction,
  fence: PublicationFence,
): Promise<PublicationPersistenceResult<PublicationArtifactBuildRead>> {
  const publication = await requireSealedLivePublication(transaction, fence);
  if (!publication.ok) return publication;
  const planning = await readPlanning(transaction, fence);
  if (!planning.ok) return planning;
  const rows = await transaction.select().from(workshopReleasePublicationObjects).where(eq(
    workshopReleasePublicationObjects.releasePublicationId,
    fence.releasePublicationId,
  )).orderBy(asc(workshopReleasePublicationObjects.ordinal));
  const [buildRow] = await transaction.select().from(workshopPublicationBuilds).where(eq(
    workshopPublicationBuilds.releasePublicationId,
    fence.releasePublicationId,
  ));
  try {
    const ledgers = rows.map(mapObject);
    const artifact = ledgers.find(({ object }) => object.kind === 'artifact');
    const assetLedgers = ledgers.filter((ledger): ledger is typeof ledger & {
      object: Extract<PublicationObjectLedgerDataV2['object'], { kind: 'asset' }>;
      status: 'verified';
    } => ledger.object.kind === 'asset' && ledger.status === 'verified');
    if (
      !artifact
      || artifact.object.kind !== 'artifact'
      || assetLedgers.length !== planning.value.assets.length
      || publication.value.objectPlanHash !== artifact.objectInventoryHash
    ) return failure('state_conflict');
    const sourceByAssetId = new Map(planning.value.assets.map((source) => [
      source.assetId,
      source,
    ]));
    const assets: PublicationVerifiedAsset[] = assetLedgers.map((ledger) => {
      const source = sourceByAssetId.get(ledger.object.assetId);
      if (!source || !sameMetadata(source.metadata, ledger.object)) {
        throw new TypeError('Verified publication asset source is inconsistent');
      }
      return Object.freeze({ ledger, source });
    });
    const existingBuild = buildRow ? decodeBuildEnvelope(buildRow) : null;
    if (existingBuild && (
      existingBuild.data.releasePublicationId !== fence.releasePublicationId
      || existingBuild.data.buildPlanHash !== publication.value.inputHash
      || existingBuild.data.objectInventoryHash !== publication.value.objectPlanHash
      || existingBuild.data.artifactObjectId !== artifact.objectId
      || existingBuild.data.buildPlan.data.plannedReleaseId
        !== publication.value.plannedReleaseId
    )) return failure('data_integrity');
    return success(Object.freeze({
      ...planning.value,
      objectInventoryHash: publication.value.objectPlanHash!,
      assets: Object.freeze(assets),
      artifact: artifact as PublicationArtifactBuildRead['artifact'],
      existingBuild,
    }));
  } catch {
    return failure('data_integrity');
  }
}

async function freezeBuild(
  transaction: WorkshopDatabaseTransaction,
  record: FreezePublicationBuildRecord,
): Promise<PublicationPersistenceResult<FrozenPublicationBuildResult>> {
  const publication = await requireSealedLivePublication(transaction, record.fence);
  if (!publication.ok) return publication;
  const artifactRow = await lockObject(
    transaction,
    record.fence,
    record.build.data.artifactObjectId,
  );
  if (!artifactRow || artifactRow.kind !== 'artifact') return failure('not_found');
  const [existingRow] = await transaction.select().from(workshopPublicationBuilds).where(eq(
    workshopPublicationBuilds.releasePublicationId,
    record.fence.releasePublicationId,
  )).for('update');
  try {
    const build = decodePersistedPublicationBuild(
      record.build.envelope,
      record.build.hash,
    ).data;
    if (!canonicalEqual(build, record.build.data)) return failure('data_integrity');
    if (existingRow) {
      const existingBuild = decodeBuildEnvelope(existingRow);
      const artifact = mapObject(artifactRow);
      const replayCandidate = {
        ...build,
        buildId: existingBuild.data.buildId,
        builtAt: existingBuild.data.builtAt,
      };
      if (
        !canonicalEqual(existingBuild.data, replayCandidate)
        || record.artifactObject.sha256 !== existingBuild.data.artifact.sha256
        || record.artifactObject.byteLength !== existingBuild.data.artifact.byteLength
        || artifact.object.kind !== 'artifact'
        || artifact.object.sha256 !== existingBuild.data.artifact.sha256
        || artifact.object.byteLength !== existingBuild.data.artifact.byteLength
      ) return failure('object_conflict');
      return success(Object.freeze({
        build: existingBuild,
        artifact: artifact as FrozenPublicationBuildResult['artifact'],
      }));
    }
    if (
      build.releasePublicationId !== record.fence.releasePublicationId
      || build.attemptId !== record.fence.attemptId
      || build.generation !== record.fence.generation
      || build.buildPlanHash !== publication.value.inputHash
      || build.objectInventoryHash !== publication.value.objectPlanHash
      || build.buildPlan.data.plannedReleaseId !== publication.value.plannedReleaseId
      || build.artifact.sha256 !== record.artifactObject.sha256
      || build.artifact.byteLength !== record.artifactObject.byteLength
      || artifactRow.status !== 'planned'
      || (artifactRow.sha256 !== null && artifactRow.sha256 !== record.artifactObject.sha256)
      || (artifactRow.byteLength !== null
        && artifactRow.byteLength !== record.artifactObject.byteLength)
    ) return failure('object_conflict');
    const [frozenArtifactRow] = await transaction.update(
      workshopReleasePublicationObjects,
    ).set({
      sha256: record.artifactObject.sha256,
      byteLength: record.artifactObject.byteLength,
      updatedByAttemptId: record.fence.attemptId,
      updatedByGeneration: record.fence.generation,
      updatedByWorkflowRunId: record.fence.workflowRunId,
      updatedAt: sql`statement_timestamp()`,
    }).where(and(
      eq(workshopReleasePublicationObjects.objectId, artifactRow.objectId),
      eq(workshopReleasePublicationObjects.status, 'planned'),
      isNull(workshopReleasePublicationObjects.sha256),
      isNull(workshopReleasePublicationObjects.byteLength),
    )).returning();
    if (!frozenArtifactRow) {
      throw new Error('Workshop publication artifact identity freeze lost its locked row');
    }
    await transaction.insert(workshopPublicationBuilds).values({
      buildId: build.buildId,
      releasePublicationId: build.releasePublicationId,
      plannedReleaseId: build.buildPlan.data.plannedReleaseId,
      attemptId: build.attemptId,
      generation: build.generation,
      workflowRunId: record.fence.workflowRunId,
      artifactObjectId: build.artifactObjectId,
      buildPlanHash: build.buildPlanHash,
      buildProfileHash: build.buildProfileHash,
      objectInventoryHash: build.objectInventoryHash,
      buildEnvelope: record.build.envelope,
      buildHash: record.build.hash,
      builtAt: new Date(build.builtAt),
      createdAt: new Date(build.builtAt),
    });
    return success(Object.freeze({
      build: record.build,
      artifact: mapObject(frozenArtifactRow) as FrozenPublicationBuildResult['artifact'],
    }));
  } catch (error) {
    if (error instanceof TypeError) return failure('data_integrity');
    throw error;
  }
}

type LockedPublicationPackageFacts = Readonly<{
  sourcePackage: Readonly<{
    packageRecordId: string;
    packageId: string;
    type: 'dlc' | 'mod';
    ownerProfileId: string | null;
    publisherId: string | null;
    deletedAt: Date | null;
  }>;
  relationPackageRecords: Readonly<Record<string, string>>;
}>;

function publicationRelationTargetIds(
  build: VerifiedPublicationEnvelope<PublicationBuildDataV1>,
): readonly string[] {
  const manifest = build.data.signedManifest.manifest.payload;
  return [...new Set([
    ...Object.keys(manifest.dependencies),
    ...Object.keys(manifest.conflicts),
  ].filter((targetId) => !cardComponentIdSchemaV1.safeParse(targetId).success))]
    .sort(compareBinaryText);
}

/**
 * Locks the mutable authority rows in their global order. The unlocked source
 * hint is used only to discover the MOD owner profile; every identity fact is
 * checked again after the package rows themselves are locked.
 */
async function lockPublicationPackageFacts(
  transaction: WorkshopDatabaseTransaction,
  build: VerifiedPublicationEnvelope<PublicationBuildDataV1>,
  enforceCurrentEligibility: boolean,
): Promise<PublicationPersistenceResult<LockedPublicationPackageFacts>> {
  const lineage = build.data.buildPlan.data.sourceLineage;
  const manifestPackage = build.data.signedManifest.manifest.payload.package;
  const [sourceHint] = await transaction.select({
    packageRecordId: workshopPackages.packageRecordId,
    type: workshopPackages.type,
    ownerProfileId: workshopPackages.ownerProfileId,
  }).from(workshopPackages).where(eq(
    workshopPackages.packageRecordId,
    lineage.packageRecordId,
  ));
  if (!sourceHint) return failure('data_integrity');

  const ownerProfile = sourceHint.type === 'mod' && sourceHint.ownerProfileId !== null
    ? (await transaction.select({
        profileId: workshopPublisherProfiles.profileId,
        publisherId: workshopPublisherProfiles.publisherId,
        status: workshopPublisherProfiles.status,
      }).from(workshopPublisherProfiles).where(eq(
        workshopPublisherProfiles.profileId,
        sourceHint.ownerProfileId,
      )).for('update'))[0]
    : null;
  if (sourceHint.type === 'mod' && ownerProfile === undefined) {
    return failure('data_integrity');
  }

  const relationTargetIds = publicationRelationTargetIds(build);
  const packageCondition = relationTargetIds.length === 0
    ? eq(workshopPackages.packageRecordId, lineage.packageRecordId)
    : or(
        eq(workshopPackages.packageRecordId, lineage.packageRecordId),
        inArray(workshopPackages.packageId, relationTargetIds),
      )!;
  const lockedPackages = await transaction.select({
    packageRecordId: workshopPackages.packageRecordId,
    packageId: workshopPackages.packageId,
    type: workshopPackages.type,
    ownerProfileId: workshopPackages.ownerProfileId,
    publisherId: workshopPackages.publisherId,
    deletedAt: workshopPackages.deletedAt,
  }).from(workshopPackages).where(packageCondition).orderBy(
    asc(workshopPackages.packageRecordId),
  ).for('update');
  const sourcePackage = lockedPackages.find(({ packageRecordId }) => (
    packageRecordId === lineage.packageRecordId
  ));
  if (
    sourcePackage?.packageId !== lineage.packageId
    || sourcePackage.type !== manifestPackage.type
    || sourcePackage.type !== sourceHint.type
    || sourcePackage.ownerProfileId !== sourceHint.ownerProfileId
  ) return failure('data_integrity');
  if (sourcePackage.type === 'mod') {
    if (
      manifestPackage.type !== 'mod'
      || ownerProfile === null
      || ownerProfile === undefined
      || sourcePackage.ownerProfileId !== ownerProfile.profileId
      || sourcePackage.publisherId !== ownerProfile.publisherId
      || manifestPackage.publisherId !== ownerProfile.publisherId
    ) return failure('data_integrity');
    if (enforceCurrentEligibility && ownerProfile.status !== 'active') {
      return failure('state_conflict');
    }
  } else if (
    sourcePackage.ownerProfileId !== null
    || sourcePackage.publisherId !== null
  ) {
    return failure('data_integrity');
  }

  const relationPackageRecords = Object.freeze(Object.fromEntries(
    lockedPackages.flatMap((row) => (
      row.packageRecordId === lineage.packageRecordId || row.packageId === null
        ? []
        : [[row.packageId, row.packageRecordId] as const]
    )),
  ));
  if (
    Object.keys(relationPackageRecords).length !== relationTargetIds.length
    || relationTargetIds.some((packageId) => relationPackageRecords[packageId] === undefined)
  ) return failure('data_integrity');
  if (enforceCurrentEligibility) {
    if (sourcePackage.deletedAt !== null) return failure('state_conflict');
    const dependencyTargetIds = Object.keys(
      build.data.signedManifest.manifest.payload.dependencies,
    ).filter((targetId) => !cardComponentIdSchemaV1.safeParse(targetId).success);
    const packageById = new Map(lockedPackages.flatMap((row) => (
      row.packageId === null ? [] : [[row.packageId, row] as const]
    )));
    if (dependencyTargetIds.some((targetId) => (
      packageById.get(targetId)?.deletedAt !== null
    ))) return failure('state_conflict');
  }
  return success(Object.freeze({
    sourcePackage: Object.freeze({
      ...sourcePackage,
      packageId: lineage.packageId,
    }),
    relationPackageRecords,
  }));
}

function exactExistingReleaseLineage(
  row: Pick<
    typeof workshopPackageReleases.$inferSelect,
    | 'releaseId'
    | 'releasePublicationId'
    | 'approvalDecisionId'
    | 'submissionId'
    | 'packageRecordId'
    | 'workItemId'
    | 'snapshotId'
    | 'snapshotHash'
    | 'validationRunId'
    | 'rulesetVersion'
    | 'rulesetManifestHash'
    | 'reportHash'
    | 'contentHash'
    | 'packageId'
    | 'version'
  >,
  build: VerifiedPublicationEnvelope<PublicationBuildDataV1>,
): boolean {
  const lineage = build.data.buildPlan.data.sourceLineage;
  return row.releaseId === build.data.buildPlan.data.plannedReleaseId
    && row.releasePublicationId === lineage.releasePublicationId
    && row.approvalDecisionId === lineage.approvalDecisionId
    && row.submissionId === lineage.submissionId
    && row.packageRecordId === lineage.packageRecordId
    && row.workItemId === lineage.workItemId
    && row.snapshotId === lineage.snapshotId
    && row.snapshotHash === lineage.snapshotHash
    && row.validationRunId === lineage.validationRunId
    && row.rulesetVersion === lineage.rulesetVersion
    && row.rulesetManifestHash === lineage.rulesetManifestHash
    && row.reportHash === lineage.reportHash
    && row.contentHash === lineage.contentHash
    && row.packageId === lineage.packageId
    && row.version === lineage.version;
}

async function lockCurrentEligibility(
  transaction: WorkshopDatabaseTransaction,
  fence: PublicationFence,
  read: PublicationFinalizationRead,
): Promise<PublicationPersistenceResult<PublicationCurrentEligibilityLock>> {
  const packageFacts = await lockPublicationPackageFacts(
    transaction,
    read.build,
    true,
  );
  if (!packageFacts.ok) return packageFacts;
  if (!canonicalEqual(
    packageFacts.value.relationPackageRecords,
    read.relationPackageRecords,
  )) return failure('data_integrity');

  const plan = read.build.data.buildPlan.data;
  const lineage = plan.sourceLineage;
  if (lineage.releasePublicationId !== fence.releasePublicationId) {
    return failure('data_integrity');
  }
  const packageDependencies = Object.entries(
    read.build.data.signedManifest.manifest.payload.dependencies,
  ).flatMap(([targetId, versionRange]) => {
    if (cardComponentIdSchemaV1.safeParse(targetId).success) return [];
    const packageRecordId = read.relationPackageRecords[targetId];
    return packageRecordId === undefined
      ? []
      : [{ targetId, packageRecordId, versionRange }];
  });
  if (packageDependencies.length !== Object.keys(
    read.build.data.signedManifest.manifest.payload.dependencies,
  ).filter((targetId) => !cardComponentIdSchemaV1.safeParse(targetId).success).length) {
    return failure('data_integrity');
  }

  const dependencyPackageRecordIds = packageDependencies.map(({ packageRecordId }) => (
    packageRecordId
  ));
  const collisionCondition = or(
    eq(workshopPackageReleases.releasePublicationId, fence.releasePublicationId),
    eq(workshopPackageReleases.releaseId, plan.plannedReleaseId),
    and(
      eq(workshopPackageReleases.packageRecordId, lineage.packageRecordId),
      eq(workshopPackageReleases.version, lineage.version),
    ),
    and(
      eq(workshopPackageReleases.packageId, lineage.packageId),
      eq(workshopPackageReleases.version, lineage.version),
    ),
    dependencyPackageRecordIds.length === 0
      ? undefined
      : inArray(workshopPackageReleases.packageRecordId, dependencyPackageRecordIds),
  )!;
  const lockedReleases = await transaction.select({
    releaseId: workshopPackageReleases.releaseId,
    releasePublicationId: workshopPackageReleases.releasePublicationId,
    approvalDecisionId: workshopPackageReleases.approvalDecisionId,
    submissionId: workshopPackageReleases.submissionId,
    packageRecordId: workshopPackageReleases.packageRecordId,
    workItemId: workshopPackageReleases.workItemId,
    snapshotId: workshopPackageReleases.snapshotId,
    snapshotHash: workshopPackageReleases.snapshotHash,
    validationRunId: workshopPackageReleases.validationRunId,
    rulesetVersion: workshopPackageReleases.rulesetVersion,
    rulesetManifestHash: workshopPackageReleases.rulesetManifestHash,
    reportHash: workshopPackageReleases.reportHash,
    contentHash: workshopPackageReleases.contentHash,
    packageId: workshopPackageReleases.packageId,
    version: workshopPackageReleases.version,
    yankedAt: workshopPackageReleases.yankedAt,
  }).from(workshopPackageReleases).where(collisionCondition).orderBy(
    asc(workshopPackageReleases.packageRecordId),
    asc(workshopPackageReleases.releaseId),
  ).for('update');

  const sourceCollisions = lockedReleases.filter((row) => (
    row.releasePublicationId === fence.releasePublicationId
    || row.releaseId === plan.plannedReleaseId
    || (
      row.packageRecordId === lineage.packageRecordId
      && row.version === lineage.version
    )
    || (row.packageId === lineage.packageId && row.version === lineage.version)
  ));
  if (
    sourceCollisions.length > 1
    || (
      sourceCollisions.length === 1
      && !exactExistingReleaseLineage(sourceCollisions[0]!, read.build)
    )
  ) return failure('state_conflict');

  for (const dependency of packageDependencies) {
    const satisfiable = lockedReleases.some((release) => (
      release.packageRecordId === dependency.packageRecordId
      && release.packageId === dependency.targetId
      && release.yankedAt === null
      && semver.satisfies(release.version, dependency.versionRange)
    ));
    if (!satisfiable) return failure('state_conflict');
  }
  return success(Object.freeze({ state: 'eligible' }));
}

async function readFinalization(
  transaction: WorkshopDatabaseTransaction,
  fence: PublicationFence,
): Promise<PublicationPersistenceResult<PublicationFinalizationRead>> {
  const [unlockedBuildRow] = await transaction.select().from(
    workshopPublicationBuilds,
  ).where(eq(
    workshopPublicationBuilds.releasePublicationId,
    fence.releasePublicationId,
  ));
  if (!unlockedBuildRow) return failure('data_integrity');
  let unlockedBuild: VerifiedPublicationEnvelope<PublicationBuildDataV1>;
  try {
    unlockedBuild = decodeBuildEnvelope(unlockedBuildRow);
  } catch {
    return failure('data_integrity');
  }
  const lockedPackageFacts = await lockPublicationPackageFacts(
    transaction,
    unlockedBuild,
    false,
  );
  if (!lockedPackageFacts.ok) return lockedPackageFacts;

  const [existingRelease] = await transaction.select({
    releaseId: workshopPackageReleases.releaseId,
  }).from(workshopPackageReleases).where(eq(
    workshopPackageReleases.releasePublicationId,
    fence.releasePublicationId,
  ));
  if (!existingRelease) {
    const renewed = await renewLease(transaction, fence);
    if (!renewed.ok) return renewed;
  }
  const publication = await lockPublication(transaction, fence.releasePublicationId);
  if (!publication) return failure('not_found');
  const attempt = await lockAttempt(transaction, fence.releasePublicationId, fence.attemptId);
  const replay = publication.status === 'succeeded'
    && attempt?.status === 'succeeded'
    && attempt.generation === fence.generation
    && attempt.workflowRunId === fence.workflowRunId;
  if (!replay && (
    !exactFence(publication, fence)
    || !await hasLiveFence(transaction, fence)
  )) return failure('fence_lost');

  try {
    const plan = decodePlan(publication);
    const [[buildRow], [submission], objectRows] = await Promise.all([
      transaction.select().from(workshopPublicationBuilds).where(eq(
        workshopPublicationBuilds.releasePublicationId,
        fence.releasePublicationId,
      )).for('update'),
      transaction.select().from(workshopSubmissions).where(eq(
        workshopSubmissions.submissionId,
        publication.submissionId,
      )),
      transaction.select().from(workshopReleasePublicationObjects).where(eq(
        workshopReleasePublicationObjects.releasePublicationId,
        fence.releasePublicationId,
      )).orderBy(asc(workshopReleasePublicationObjects.ordinal)),
    ]);
    if (!buildRow || !submission || submission.contentHash !== publication.contentHash) {
      return failure('data_integrity');
    }
    const submissionIdentity = publicationCanonicalIdentity(submission.contentEnvelope);
    if (
      submission.contentHash !== submissionIdentity.sha256
      || submission.payloadBytes !== submissionIdentity.payloadBytes
    ) return failure('data_integrity');
    const build = decodeBuildEnvelope(buildRow);
    if (build.hash !== unlockedBuild.hash) return failure('data_integrity');
    const submissionContent = Object.freeze({
      data: submissionContentCodec.decode(submission.contentEnvelope).data,
      envelope: submission.contentEnvelope,
      hash: submission.contentHash,
      payloadBytes: submission.payloadBytes,
    });
    const ledgers = objectRows.map(mapObject);
    const artifact = ledgers.find((ledger) => ledger.object.kind === 'artifact');
    const assets = ledgers.filter((ledger): ledger is PublicationFinalizationRead['assets'][number] => (
      ledger.object.kind === 'asset' && ledger.status === 'verified'
    ));
    if (
      !artifact
      || artifact.status !== 'verified'
      || artifact.object.kind !== 'artifact'
      || artifact.object.sha256 !== build.data.artifact.sha256
      || artifact.object.byteLength !== build.data.artifact.byteLength
      || artifact.objectId !== build.data.artifactObjectId
      || assets.length !== build.data.assetObjectIds.length
      || assets.some(({ objectId }) => !build.data.assetObjectIds.includes(objectId))
      || ledgers.some(({ status }) => status !== 'verified')
      || build.data.buildPlanHash !== publication.inputHash
      || build.data.objectInventoryHash !== publication.objectPlanHash
      || build.data.buildPlan.data.plannedReleaseId !== plan.plannedReleaseId
    ) return failure('state_conflict');

    return success(Object.freeze({
      build,
      submissionContent,
      artifact: artifact as PublicationFinalizationRead['artifact'],
      assets: Object.freeze(assets),
      relationPackageRecords: lockedPackageFacts.value.relationPackageRecords,
    }));
  } catch {
    return failure('data_integrity');
  }
}

function sameReleaseReplay(
  row: typeof workshopPackageReleases.$inferSelect,
  release: PackageReleasePrivateDataV3,
  build: VerifiedPublicationEnvelope<PublicationBuildDataV1>,
  publication: PublicationRow,
): boolean {
  const content = release.authoringSnapshot.data.content.data;
  const lineage = release.sourceLineage;
  const manifest = build.data.signedManifest;
  const buildWire = z.object({
    data: z.object({
      buildPlan: z.unknown(),
      signedManifest: z.object({ manifest: z.unknown() }),
    }),
  }).safeParse(build.envelope);
  if (!buildWire.success) return false;
  return row.releaseId === release.releaseId
    && row.releasePublicationId === release.releasePublicationId
    && row.buildId === build.data.buildId
    && row.approvalDecisionId === lineage.approvalDecisionId
    && row.submissionId === lineage.submissionId
    && row.packageRecordId === lineage.packageRecordId
    && row.workItemId === lineage.workItemId
    && row.snapshotId === lineage.snapshotId
    && row.snapshotHash === lineage.snapshotHash
    && row.validationRunId === lineage.validationRunId
    && row.rulesetVersion === lineage.rulesetVersion
    && row.rulesetManifestHash === lineage.rulesetManifestHash
    && row.reportHash === lineage.reportHash
    && row.contentHash === lineage.contentHash
    && row.packageId === lineage.packageId
    && row.version === lineage.version
    && row.displayName === content.package.displayName
    && row.summary === content.summary
    && row.baseReleaseId === lineage.baseReleaseId
    && row.environment === release.environment
    && canonicalEqual(row.buildPlanEnvelope, buildWire.data.data.buildPlan)
    && row.buildPlanHash === publication.inputHash
    && canonicalEqual(row.buildEnvelope, build.envelope)
    && row.buildHash === build.hash
    && row.buildProfileHash === build.data.buildProfileHash
    && row.authoringSnapshotHash === release.authoringSnapshotHash
    && canonicalEqual(
      row.manifestEnvelope,
      buildWire.data.data.signedManifest.manifest,
    )
    && row.manifestHash === manifest.sha256
    && row.manifestByteLength === manifest.byteLength
    && row.signatureAlgorithm === manifest.signature.algorithm
    && row.signingKeyId === manifest.signature.keyId
    && row.trustDomain === manifest.signature.trustDomain
    && row.artifactObjectId === release.artifact.objectId
    && row.artifactStore === 'private'
    && row.artifactStoreIdentity === release.artifact.storeIdentity
    && row.artifactPathname === release.artifact.pathname
    && row.artifactDownloadUrl === null
    && row.artifactEtag === release.artifact.etag
    && row.artifactSha256 === release.artifact.sha256
    && row.artifactByteLength === release.artifact.byteLength
    && row.artifactContentType === release.artifact.contentType
    && iso(row.publishedAt) === release.publishedAt;
}

async function sameReleaseProjectionReplay(
  transaction: WorkshopDatabaseTransaction,
  row: typeof workshopPackageReleases.$inferSelect,
  release: PackageReleasePrivateDataV3,
  build: VerifiedPublicationEnvelope<PublicationBuildDataV1>,
  publication: PublicationRow,
): Promise<boolean> {
  if (!sameReleaseReplay(row, release, build, publication)) return false;

  const [authoringSnapshot] = await transaction.select().from(
    workshopPackageReleaseAuthoringSnapshots,
  ).where(and(
    eq(workshopPackageReleaseAuthoringSnapshots.releaseId, release.releaseId),
    eq(
      workshopPackageReleaseAuthoringSnapshots.packageRecordId,
      release.sourceLineage.packageRecordId,
    ),
  )).for('update');
  if (
    !authoringSnapshot
    || authoringSnapshot.sourceSubmissionId !== release.sourceLineage.submissionId
    || authoringSnapshot.sourceContentHash !== release.sourceLineage.contentHash
    || !canonicalEqual(authoringSnapshot.snapshotEnvelope, release.authoringSnapshot)
    || authoringSnapshot.snapshotHash !== release.authoringSnapshotHash
    || iso(authoringSnapshot.createdAt) !== release.publishedAt
  ) return false;

  const relationRows = await transaction.select().from(
    workshopPackageReleaseRelations,
  ).where(eq(
    workshopPackageReleaseRelations.releaseId,
    release.releaseId,
  )).orderBy(
    asc(workshopPackageReleaseRelations.relationKind),
    asc(workshopPackageReleaseRelations.targetId),
  ).for('update');
  if (relationRows.some(({ packageRecordId }) => (
    packageRecordId !== release.sourceLineage.packageRecordId
  ))) return false;
  const persistedRelations = relationRows.map((relation) => ({
    relationKind: relation.relationKind,
    targetKind: relation.targetKind,
    targetId: relation.targetId,
    targetPackageRecordId: relation.targetPackageRecordId,
    versionRange: relation.versionRange,
  })).sort((left, right) => {
    const leftKey = `${left.relationKind}\0${left.targetId}`;
    const rightKey = `${right.relationKind}\0${right.targetId}`;
    return leftKey < rightKey ? -1 : leftKey > rightKey ? 1 : 0;
  });
  const expectedRelations = [...release.relations].sort((left, right) => {
    const leftKey = `${left.relationKind}\0${left.targetId}`;
    const rightKey = `${right.relationKind}\0${right.targetId}`;
    return leftKey < rightKey ? -1 : leftKey > rightKey ? 1 : 0;
  });
  if (!canonicalEqual(persistedRelations, expectedRelations)) return false;

  const entryRows = await transaction.select().from(
    workshopPackageReleaseEntries,
  ).where(eq(
    workshopPackageReleaseEntries.releaseId,
    release.releaseId,
  )).orderBy(asc(workshopPackageReleaseEntries.entryId)).for('update');
  if (entryRows.some(({ packageRecordId }) => (
    packageRecordId !== release.sourceLineage.packageRecordId
  ))) return false;
  const persistedEntries = entryRows.map((entry) => ({
    entryId: `entry_${entry.entryId}`,
    kind: entry.kind,
    orderGroup: entry.orderGroup,
    ordinal: entry.ordinal,
    archivePath: entry.archivePath,
    defaultEnabled: entry.defaultEnabled,
    contentHash: entry.contentHash,
    byteLength: entry.byteLength,
  }));
  const expectedEntries = [...release.entries].sort((left, right) => (
    left.entryId < right.entryId ? -1 : left.entryId > right.entryId ? 1 : 0
  ));
  if (!canonicalEqual(persistedEntries, expectedEntries)) return false;

  const assetRows = await transaction.select().from(
    workshopPackageReleaseAssets,
  ).where(eq(
    workshopPackageReleaseAssets.releaseId,
    release.releaseId,
  )).orderBy(asc(workshopPackageReleaseAssets.assetId)).for('update');
  if (assetRows.some(({ packageRecordId }) => (
    packageRecordId !== release.sourceLineage.packageRecordId
  ))) return false;
  const persistedAssets = assetRows.map((asset) => ({
    objectId: asset.objectId,
    publicStoreIdentity: asset.storeIdentity,
    pathname: asset.pathname,
    url: asset.url,
    downloadUrl: asset.downloadUrl,
    etag: asset.etag,
    assetId: `asset_${asset.assetId}`,
    label: asset.label,
    virtualPath: asset.virtualPath,
    normalizerVersion: asset.normalizerVersion,
    blobId: asset.blobId,
    sha256: asset.sha256,
    mimeType: asset.mimeType,
    width: asset.width,
    height: asset.height,
    byteLength: asset.byteLength,
    blurDataURL: asset.blurDataUrl,
  }));
  const expectedAssets = [...release.assets].sort((left, right) => (
    left.assetId < right.assetId ? -1 : left.assetId > right.assetId ? 1 : 0
  )).map(({ contentType: _contentType, ...asset }) => asset);
  return canonicalEqual(persistedAssets, expectedAssets);
}

function sameVerifiedReleaseObjectInventory(
  release: PackageReleasePrivateDataV3,
  rows: readonly ObjectRow[],
): boolean {
  try {
    const ledgers = rows.map(mapObject);
    if (
      ledgers.length !== release.assets.length + 1
      || ledgers.some(({ status, destination, owner, environment }) => (
        status !== 'verified'
        || destination === null
        || owner.packageRecordId !== release.sourceLineage.packageRecordId
        || owner.packageId !== release.sourceLineage.packageId
        || owner.version !== release.sourceLineage.version
        || environment !== release.environment
      ))
      || ledgers.some((ledger) => (
        ledger.buildPlanHash !== release.build.data.buildPlanHash
        || ledger.objectInventoryHash !== release.build.data.objectInventoryHash
        || ledger.publicOrigin !== release.build.data.buildPlan.data.publicOrigin
      ))
    ) return false;

    const artifact = ledgers.find(({ object }) => object.kind === 'artifact');
    if (
      artifact === undefined
      || artifact.object.kind !== 'artifact'
      || artifact.destination?.store !== 'private'
      || artifact.objectId !== release.artifact.objectId
      || artifact.storeIdentity !== release.artifact.storeIdentity
      || artifact.pathname !== release.artifact.pathname
      || artifact.destination.etag !== release.artifact.etag
      || artifact.destination.contentType !== release.artifact.contentType
      || artifact.object.sha256 !== release.artifact.sha256
      || artifact.object.byteLength !== release.artifact.byteLength
    ) return false;

    const assetLedgers = new Map(ledgers.flatMap((ledger) => (
      ledger.object.kind === 'asset' ? [[ledger.objectId, ledger] as const] : []
    )));
    return assetLedgers.size === release.assets.length
      && release.assets.every((asset) => {
        const ledger = assetLedgers.get(asset.objectId);
        return ledger !== undefined
          && ledger.object.kind === 'asset'
          && ledger.destination?.store === 'public'
          && ledger.storeIdentity === asset.publicStoreIdentity
          && ledger.pathname === asset.pathname
          && ledger.destination.url === asset.url
          && ledger.destination.downloadUrl === asset.downloadUrl
          && ledger.destination.etag === asset.etag
          && ledger.destination.contentType === asset.contentType
          && ledger.object.assetId === asset.assetId
          && ledger.object.normalizerVersion === asset.normalizerVersion
          && ledger.object.blobId === asset.blobId
          && ledger.object.sha256 === asset.sha256
          && ledger.object.mimeType === asset.mimeType
          && ledger.object.width === asset.width
          && ledger.object.height === asset.height
          && ledger.object.byteLength === asset.byteLength
          && ledger.object.blurDataURL === asset.blurDataURL;
      });
  } catch {
    return false;
  }
}

async function lockFinalization(
  transaction: WorkshopDatabaseTransaction,
  fence: PublicationFence,
  read: PublicationFinalizationRead,
): Promise<PublicationPersistenceResult<PublicationFinalizationLock>> {
  const packageFacts = await lockPublicationPackageFacts(
    transaction,
    read.build,
    false,
  );
  if (!packageFacts.ok) return packageFacts;
  if (!canonicalEqual(
    packageFacts.value.relationPackageRecords,
    read.relationPackageRecords,
  )) return failure('data_integrity');

  const [existingRelease] = await transaction.select({
    publishedAt: workshopPackageReleases.publishedAt,
  }).from(workshopPackageReleases).where(eq(
    workshopPackageReleases.releasePublicationId,
    fence.releasePublicationId,
  )).for('update');
  if (existingRelease) {
    return success(Object.freeze({ publishedAt: iso(existingRelease.publishedAt) }));
  }
  if (packageFacts.value.sourcePackage.deletedAt !== null) {
    return failure('state_conflict');
  }
  const renewed = await renewLease(transaction, fence);
  if (!renewed.ok) return renewed;
  return success(Object.freeze({
    publishedAt: await readStatementTimestamp(transaction),
  }));
}

type ReleaseFinalizationContext = Readonly<{
  release: PackageReleasePrivateDataV3;
  packages: readonly (typeof workshopPackages.$inferSelect)[];
  publication: PublicationRow;
  attempt: AttemptRow;
  objects: readonly ObjectRow[];
  existingRelease: typeof workshopPackageReleases.$inferSelect | null;
  build: VerifiedPublicationEnvelope<PublicationBuildDataV1>;
}>;

/** Acquires the shared package -> publication -> attempt -> object -> release -> build lock order. */
async function lockReleaseFinalizationContext(
  transaction: WorkshopDatabaseTransaction,
  record: FinalizePublicationRecord,
): Promise<PublicationPersistenceResult<ReleaseFinalizationContext>> {
  let release: PackageReleasePrivateDataV3;
  try {
    release = packageReleasePrivateDataSchemaV3.parse(record.release);
    if (canonicalHash(release.authoringSnapshot) !== release.authoringSnapshotHash) {
      return failure('data_integrity');
    }
  } catch {
    return failure('data_integrity');
  }
  const targetPackageRecordIds = release.relations.flatMap((relation) => (
    relation.targetKind === 'package' ? [relation.targetPackageRecordId] : []
  ));
  const packageRecordIds = [...new Set([
    release.sourceLineage.packageRecordId,
    ...targetPackageRecordIds,
  ])].sort(compareBinaryText);
  const packages = await transaction.select().from(workshopPackages).where(inArray(
    workshopPackages.packageRecordId,
    packageRecordIds,
  )).orderBy(asc(workshopPackages.packageRecordId)).for('update');
  if (packages.length !== packageRecordIds.length) return failure('not_found');
  const packageByRecord = new Map(packages.map((row) => [row.packageRecordId, row]));
  if (
    packageByRecord.get(release.sourceLineage.packageRecordId)?.packageId
      !== release.sourceLineage.packageId
    || release.relations.some((relation) => relation.targetKind === 'package' && (
      packageByRecord.get(relation.targetPackageRecordId)?.packageId !== relation.targetId
    ))
  ) return failure('state_conflict');

  const publication = await lockPublication(transaction, record.fence.releasePublicationId);
  if (!publication) return failure('not_found');
  const attempt = await lockAttempt(
    transaction,
    record.fence.releasePublicationId,
    record.fence.attemptId,
  );
  if (!attempt) return failure('not_found');
  const objects = await transaction.select().from(
    workshopReleasePublicationObjects,
  ).where(eq(
    workshopReleasePublicationObjects.releasePublicationId,
    record.fence.releasePublicationId,
  )).orderBy(asc(workshopReleasePublicationObjects.ordinal)).for('update');
  const [existingRelease] = await transaction.select().from(
    workshopPackageReleases,
  ).where(eq(
    workshopPackageReleases.releasePublicationId,
    record.fence.releasePublicationId,
  )).for('update');
  const [persistedBuildRow] = await transaction.select().from(
    workshopPublicationBuilds,
  ).where(eq(
    workshopPublicationBuilds.releasePublicationId,
    record.fence.releasePublicationId,
  )).for('update');
  let build: VerifiedPublicationEnvelope<PublicationBuildDataV1>;
  try {
    if (!persistedBuildRow) return failure('data_integrity');
    build = decodeBuildEnvelope(persistedBuildRow);
    const plan = decodePlanEnvelope(publication);
    const buildWire = z.object({
      data: z.object({ buildPlan: z.unknown() }),
    }).parse(build.envelope);
    if (
      !canonicalEqual(build.data, release.build.data)
      || !canonicalEqual(plan.envelope, buildWire.data.buildPlan)
      || build.data.buildPlanHash !== publication.inputHash
      || publication.plannedReleaseId !== release.releaseId
      || build.data.attemptId !== record.fence.attemptId
      || build.data.generation !== record.fence.generation
      || attempt.generation !== record.fence.generation
      || attempt.workflowRunId !== record.fence.workflowRunId
      || persistedBuildRow.attemptId !== record.fence.attemptId
      || persistedBuildRow.generation !== record.fence.generation
      || persistedBuildRow.workflowRunId !== record.fence.workflowRunId
    ) return failure('data_integrity');
  } catch {
    return failure('data_integrity');
  }
  return success(Object.freeze({
    release,
    packages,
    publication,
    attempt,
    objects,
    existingRelease: existingRelease ?? null,
    build,
  }));
}

async function materializeRelease(
  transaction: WorkshopDatabaseTransaction,
  record: MaterializeReleaseRecord,
): Promise<PublicationPersistenceResult<MaterializeReleaseResult>> {
  const context = await lockReleaseFinalizationContext(transaction, record);
  if (!context.ok) return context;
  const {
    release,
    packages,
    publication,
    objects,
    existingRelease,
    build: persistedBuild,
  } = context.value;
  if (!sameVerifiedReleaseObjectInventory(release, objects)) {
    return failure('data_integrity');
  }
  if (existingRelease) {
    return await sameReleaseProjectionReplay(
      transaction,
      existingRelease,
      release,
      persistedBuild,
      publication,
    )
      ? success(Object.freeze({ releaseId: existingRelease.releaseId, changed: false }))
      : failure('data_integrity');
  }
  const sourcePackage = packages.find(({ packageRecordId }) => (
    packageRecordId === release.sourceLineage.packageRecordId
  ));
  if (sourcePackage === undefined) return failure('data_integrity');
  if (sourcePackage.deletedAt !== null) return failure('state_conflict');

  const build = release.build.data;
  const lineage = release.sourceLineage;
  const content = release.authoringSnapshot.data.content.data;
  const manifest = build.signedManifest;
  const artifactObjectRow = objects.find(({ kind }) => kind === 'artifact');
  if (
    artifactObjectRow?.store !== 'private'
    || artifactObjectRow.url === null
    || artifactObjectRow.downloadUrl !== null
  ) return failure('data_integrity');
  await transaction.insert(workshopPackageReleases).values({
    releaseId: release.releaseId,
    releasePublicationId: release.releasePublicationId,
    buildId: build.buildId,
    approvalDecisionId: lineage.approvalDecisionId,
    submissionId: lineage.submissionId,
    packageRecordId: lineage.packageRecordId,
    workItemId: lineage.workItemId,
    snapshotId: lineage.snapshotId,
    snapshotHash: lineage.snapshotHash,
    validationRunId: lineage.validationRunId,
    rulesetVersion: lineage.rulesetVersion,
    rulesetManifestHash: lineage.rulesetManifestHash,
    reportHash: lineage.reportHash,
    contentHash: lineage.contentHash,
    packageId: lineage.packageId,
    version: lineage.version,
    displayName: content.package.displayName,
    summary: content.summary,
    baseReleaseId: lineage.baseReleaseId,
    environment: release.environment,
    buildPlanEnvelope: publication.inputEnvelope,
    buildPlanHash: publication.inputHash,
    buildEnvelope: persistedBuild.envelope,
    buildHash: persistedBuild.hash,
    buildProfileHash: build.buildProfileHash,
    authoringSnapshotHash: release.authoringSnapshotHash,
    manifestEnvelope: manifest.manifest,
    manifestHash: manifest.sha256,
    manifestByteLength: manifest.byteLength,
    signatureAlgorithm: manifest.signature.algorithm,
    signingKeyId: manifest.signature.keyId,
    trustDomain: manifest.signature.trustDomain,
    artifactObjectId: release.artifact.objectId,
    artifactStore: 'private',
    artifactStoreIdentity: release.artifact.storeIdentity,
    artifactPathname: release.artifact.pathname,
    artifactUrl: artifactObjectRow.url,
    artifactDownloadUrl: null,
    artifactEtag: release.artifact.etag,
    artifactSha256: release.artifact.sha256,
    artifactByteLength: release.artifact.byteLength,
    artifactContentType: release.artifact.contentType,
    publishedAt: new Date(release.publishedAt),
  });
  await transaction.insert(workshopPackageReleaseAuthoringSnapshots).values({
    releaseId: release.releaseId,
    packageRecordId: lineage.packageRecordId,
    sourceSubmissionId: lineage.submissionId,
    sourceContentHash: lineage.contentHash,
    snapshotEnvelope: release.authoringSnapshot,
    snapshotHash: release.authoringSnapshotHash,
    createdAt: new Date(release.publishedAt),
  });
  if (release.relations.length > 0) {
    await transaction.insert(workshopPackageReleaseRelations).values(
      release.relations.map((relation) => ({
        releaseId: release.releaseId,
        packageRecordId: lineage.packageRecordId,
        relationKind: relation.relationKind,
        targetKind: relation.targetKind,
        targetId: relation.targetId,
        targetPackageRecordId: relation.targetPackageRecordId,
        versionRange: relation.versionRange,
      })),
    );
  }
  if (release.entries.length > 0) {
    await transaction.insert(workshopPackageReleaseEntries).values(
      release.entries.map((entry) => ({
        releaseId: release.releaseId,
        packageRecordId: lineage.packageRecordId,
        entryId: entry.entryId.slice('entry_'.length),
        kind: entry.kind,
        orderGroup: entry.orderGroup,
        ordinal: entry.ordinal,
        archivePath: entry.archivePath,
        defaultEnabled: entry.defaultEnabled,
        contentHash: entry.contentHash,
        byteLength: entry.byteLength,
      })),
    );
  }
  if (release.assets.length > 0) {
    await transaction.insert(workshopPackageReleaseAssets).values(
      release.assets.map((asset) => ({
        releaseId: release.releaseId,
        packageRecordId: lineage.packageRecordId,
        assetId: asset.assetId.slice('asset_'.length),
        objectId: asset.objectId,
        label: asset.label,
        virtualPath: asset.virtualPath,
        blobId: asset.blobId,
        sha256: asset.sha256,
        normalizerVersion: asset.normalizerVersion,
        mimeType: asset.mimeType,
        width: asset.width,
        height: asset.height,
        byteLength: asset.byteLength,
        blurDataUrl: asset.blurDataURL,
        storeIdentity: asset.publicStoreIdentity,
        pathname: asset.pathname,
        url: asset.url,
        downloadUrl: asset.downloadUrl,
        etag: asset.etag,
      })),
    );
  }
  return success(Object.freeze({ releaseId: release.releaseId, changed: true }));
}

async function completeFinalization(
  transaction: WorkshopDatabaseTransaction,
  record: CompletePublicationFinalizationRecord,
): Promise<PublicationPersistenceResult<CompletePublicationFinalizationResult>> {
  const context = await lockReleaseFinalizationContext(transaction, record);
  if (!context.ok) return context;
  const {
    release,
    packages,
    publication,
    attempt,
    objects,
    existingRelease,
    build,
  } = context.value;
  const sourcePackage = packages.find(({ packageRecordId }) => (
    packageRecordId === release.sourceLineage.packageRecordId
  ));
  if (sourcePackage === undefined) return failure('data_integrity');
  if (!existingRelease) return failure('state_conflict');
  if (!sameVerifiedReleaseObjectInventory(release, objects)) {
    return failure('data_integrity');
  }
  if (!await sameReleaseProjectionReplay(
    transaction,
    existingRelease,
    release,
    build,
    publication,
  )) return failure('data_integrity');

  const [workflow] = await transaction.select().from(
    workshopPackageVersionWorkflows,
  ).where(and(
    eq(
      workshopPackageVersionWorkflows.packageRecordId,
      release.sourceLineage.packageRecordId,
    ),
    eq(workshopPackageVersionWorkflows.workItemId, release.sourceLineage.workItemId),
  )).for('update');
  if (!workflow) return failure('not_found');

  if (publication.status === 'succeeded') {
    return attempt.status === 'succeeded'
      && workflow.status === 'published'
      && sourcePackage.firstPublishedAt !== null
      ? success(Object.freeze({ releaseId: release.releaseId, changed: false }))
      : failure('data_integrity');
  }
  if (
    sourcePackage.deletedAt !== null
    || workflow.status !== 'publishing'
  ) return failure('state_conflict');
  if (
    !exactFence(publication, record.fence)
    || !await hasLiveFence(transaction, record.fence)
    || attempt.status !== 'running'
    || attempt.generation !== record.fence.generation
    || attempt.workflowRunId !== record.fence.workflowRunId
    || publication.plannedReleaseId !== release.releaseId
  ) return failure('fence_lost');

  const lineage = release.sourceLineage;
  const publishedAt = new Date(release.publishedAt);
  const [packageUpdated] = await transaction.update(workshopPackages).set({
    firstPublishedAt: sql`coalesce(${workshopPackages.firstPublishedAt}, ${publishedAt})`,
    // Availability may have changed while this publication was running. Never
    // move the aggregate clock behind that later authority transition.
    updatedAt: sql`greatest(${workshopPackages.updatedAt}, ${publishedAt})`,
  }).where(and(
    eq(workshopPackages.packageRecordId, lineage.packageRecordId),
    isNull(workshopPackages.deletedAt),
  )).returning({ packageRecordId: workshopPackages.packageRecordId });
  const [workflowUpdated] = await transaction.update(workshopPackageVersionWorkflows).set({
    status: 'published',
    completedAt: publishedAt,
    updatedAt: publishedAt,
  }).where(and(
    eq(workshopPackageVersionWorkflows.packageRecordId, lineage.packageRecordId),
    eq(workshopPackageVersionWorkflows.workItemId, lineage.workItemId),
    eq(workshopPackageVersionWorkflows.status, 'publishing'),
  )).returning({ workItemId: workshopPackageVersionWorkflows.workItemId });
  const [publicationUpdated] = await transaction.update(workshopReleasePublications).set({
    status: 'succeeded',
    activeAttemptId: null,
    activeWorkflowRunId: null,
    leaseAcquiredAt: null,
    leaseRenewedAt: null,
    leaseExpiresAt: null,
    updatedAt: publishedAt,
  }).where(and(
    eq(workshopReleasePublications.releasePublicationId, record.fence.releasePublicationId),
    eq(workshopReleasePublications.status, 'running'),
    eq(workshopReleasePublications.activeAttemptId, record.fence.attemptId),
    eq(workshopReleasePublications.activeWorkflowRunId, record.fence.workflowRunId),
    eq(workshopReleasePublications.leaseGeneration, record.fence.generation),
    sql`${workshopReleasePublications.leaseExpiresAt} > statement_timestamp()`,
  )).returning({ releasePublicationId: workshopReleasePublications.releasePublicationId });
  const [attemptUpdated] = await transaction.update(workshopPublicationAttempts).set({
    status: 'succeeded',
    finishedAt: publishedAt,
    updatedAt: publishedAt,
  }).where(and(
    eq(workshopPublicationAttempts.attemptId, record.fence.attemptId),
    eq(workshopPublicationAttempts.status, 'running'),
    eq(workshopPublicationAttempts.workflowRunId, record.fence.workflowRunId),
    eq(workshopPublicationAttempts.generation, record.fence.generation),
  )).returning({ attemptId: workshopPublicationAttempts.attemptId });
  if (!packageUpdated || !workflowUpdated || !publicationUpdated || !attemptUpdated) {
    throw new Error('Workshop publication finalization lost a locked invariant');
  }
  return success(Object.freeze({ releaseId: release.releaseId, changed: true }));
}

async function materializeReleasePreflight(
  transaction: WorkshopDatabaseTransaction,
  record: FinalizePublicationRecord,
): Promise<PublicationPersistenceResult<FinalizePublicationResult>> {
  const context = await lockReleaseFinalizationContext(transaction, record);
  if (!context.ok) return context;
  const {
    release,
    packages,
    publication,
    attempt,
    objects,
    existingRelease,
    build,
  } = context.value;
  const sourcePackage = packages.find(({ packageRecordId }) => (
    packageRecordId === release.sourceLineage.packageRecordId
  ));
  if (sourcePackage === undefined) return failure('data_integrity');
  if (existingRelease && !sameVerifiedReleaseObjectInventory(release, objects)) {
    return failure('data_integrity');
  }
  if (existingRelease && !await sameReleaseProjectionReplay(
    transaction,
    existingRelease,
    release,
    build,
    publication,
  )) return failure('data_integrity');
  if (publication.status === 'succeeded') {
    return existingRelease && attempt.status === 'succeeded'
      ? success(Object.freeze({ releaseId: existingRelease.releaseId, changed: false }))
      : failure('data_integrity');
  }
  if (sourcePackage.deletedAt !== null) {
    return failure('state_conflict');
  }
  if (
    !exactFence(publication, record.fence)
    || !await hasLiveFence(transaction, record.fence)
    || attempt.status !== 'running'
    || attempt.generation !== record.fence.generation
    || attempt.workflowRunId !== record.fence.workflowRunId
    || publication.plannedReleaseId !== release.releaseId
    || objects.length === 0
    || objects.some(({ status }) => status !== 'verified')
  ) return failure('fence_lost');
  return success(Object.freeze({ releaseId: release.releaseId, changed: false }));
}

/** Temporary pre-Registry compatibility path; keep the old all-or-nothing contract. */
async function finalize(
  transaction: WorkshopDatabaseTransaction,
  record: FinalizePublicationRecord,
): Promise<PublicationPersistenceResult<FinalizePublicationResult>> {
  const preflight = await materializeReleasePreflight(transaction, record);
  if (!preflight.ok) return preflight;
  const materialized = await materializeRelease(transaction, record);
  if (!materialized.ok) return materialized;
  const completed = await completeFinalization(transaction, record);
  if (!completed.ok) {
    if (materialized.value.changed) {
      throw new Error('Workshop publication compatibility finalization must roll back');
    }
    return completed;
  }
  return success(Object.freeze({
    releaseId: completed.value.releaseId,
    changed: materialized.value.changed || completed.value.changed,
  }));
}

async function recordFailure(
  transaction: WorkshopDatabaseTransaction,
  record: RecordPublicationFailureRecord,
) {
  const publication = await lockPublication(transaction, record.releasePublicationId);
  if (!publication) return failure('not_found');
  const attempt = await lockAttempt(
    transaction,
    record.releasePublicationId,
    record.attemptId,
  );
  if (!attempt) return failure('not_found');
  const envelope = publicationFailureCodec.encode(record.failure);
  const failureHash = canonicalHash(envelope);
  if (attempt.status === 'failed') {
    return canonicalEqual(attempt.failureEnvelope, envelope)
      ? success(Object.freeze({ changed: false }))
      : failure('fence_lost');
  }

  if (record.generation === null) {
    if (
      attempt.status !== 'pending'
      || record.workflowRunId === null
      || attempt.workflowRunId !== record.workflowRunId
      || attempt.generation !== null
    ) return failure('fence_lost');
    const [failed] = await transaction.update(workshopPublicationAttempts).set({
      status: 'failed',
      failureEnvelope: envelope,
      failureHash,
      finishedAt: sql`statement_timestamp()`,
      updatedAt: sql`statement_timestamp()`,
    }).where(and(
      eq(workshopPublicationAttempts.attemptId, record.attemptId),
      eq(workshopPublicationAttempts.status, 'pending'),
      eq(workshopPublicationAttempts.workflowRunId, record.workflowRunId),
      isNull(workshopPublicationAttempts.generation),
    )).returning({ attemptId: workshopPublicationAttempts.attemptId });
    return failed
      ? success(Object.freeze({ changed: true }))
      : failure('fence_lost');
  }

  if (
    record.workflowRunId === null
    || !exactFence(publication, {
      releasePublicationId: record.releasePublicationId,
      attemptId: record.attemptId,
      generation: record.generation,
      workflowRunId: record.workflowRunId,
    })
    || attempt.status !== 'running'
    || attempt.generation !== record.generation
    || attempt.workflowRunId !== record.workflowRunId
  ) return failure('fence_lost');
  const [released] = await transaction.update(workshopReleasePublications).set({
    status: 'failed',
    activeAttemptId: null,
    activeWorkflowRunId: null,
    leaseAcquiredAt: null,
    leaseRenewedAt: null,
    leaseExpiresAt: null,
    updatedAt: sql`statement_timestamp()`,
  }).where(and(
    eq(workshopReleasePublications.releasePublicationId, record.releasePublicationId),
    eq(workshopReleasePublications.status, 'running'),
    eq(workshopReleasePublications.activeAttemptId, record.attemptId),
    eq(workshopReleasePublications.activeWorkflowRunId, record.workflowRunId),
    eq(workshopReleasePublications.leaseGeneration, record.generation),
  )).returning({ releasePublicationId: workshopReleasePublications.releasePublicationId });
  if (!released) return failure('fence_lost');
  const [failed] = await transaction.update(workshopPublicationAttempts).set({
    status: 'failed',
    failureEnvelope: envelope,
    failureHash,
    finishedAt: sql`statement_timestamp()`,
    updatedAt: sql`statement_timestamp()`,
  }).where(and(
    eq(workshopPublicationAttempts.attemptId, record.attemptId),
    eq(workshopPublicationAttempts.status, 'running'),
    eq(workshopPublicationAttempts.workflowRunId, record.workflowRunId),
    eq(workshopPublicationAttempts.generation, record.generation),
  )).returning({ attemptId: workshopPublicationAttempts.attemptId });
  if (!failed) {
    throw new Error('Workshop publication failure lost its locked attempt');
  }
  const [workflowUpdated] = await transaction.update(
    workshopPackageVersionWorkflows,
  ).set({
    status: 'publish_failed',
    updatedAt: sql`statement_timestamp()`,
  }).where(and(
    eq(workshopPackageVersionWorkflows.packageRecordId, publication.packageRecordId),
    eq(workshopPackageVersionWorkflows.workItemId, publication.workItemId),
    eq(workshopPackageVersionWorkflows.status, 'publishing'),
  )).returning({ workItemId: workshopPackageVersionWorkflows.workItemId });
  if (!workflowUpdated) {
    throw new Error('Workshop publication failure lost its workflow transition');
  }
  return success(Object.freeze({ changed: true }));
}

export function createDrizzleWorkshopPublicationPersistence():
WorkshopPublicationPersistence<WorkshopDatabaseTransaction> {
  return Object.freeze({
    readStatementTimestamp,
    readStatus,
    prepareWorkflowDispatch,
    registerManualRetry,
    recordStartFailure,
    recordWorkflowStarted,
    claimAttempt,
    renewLease,
    readPlanning,
    planObjects,
    listAssetTasks,
    recordObjectWritten,
    recordObjectVerified,
    readArtifactBuild,
    freezeBuild,
    readFinalization,
    lockCurrentEligibility,
    lockFinalization,
    materializeRelease,
    completeFinalization,
    finalize,
    recordFailure,
  });
}
