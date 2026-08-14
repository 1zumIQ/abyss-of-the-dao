import 'server-only';

import {
  and,
  count,
  desc,
  eq,
  inArray,
  isNull,
  sql,
} from 'drizzle-orm';

import {
  publicationAttemptLeaseExpiredFailureV1,
  publicationAttemptSupersededFailureV1,
  publicationFailureCodec,
} from '@/modules/publication/domain';
import type { WorkshopDatabaseTransaction } from '@/modules/identity/server';
import {
  workshopPackageReleases,
  workshopPackageVersionWorkflows,
  workshopPublicationAttempts,
  workshopReleasePublicationLineage,
  workshopReleasePublications,
} from '@/platform/database/schema';

import type {
  ClaimPublicationAttemptResult,
  PublicationDispatchPreparation,
  PublicationFence,
  PublicationPersistenceResult,
  PublicationStatusRead,
  RecordPublicationFailureRecord,
  RegisterManualPublicationRetryRecord,
  RegisterManualPublicationRetryResult,
} from '../persistence';
import { decodePersistedPublicationBuildPlan } from '../canonical';
import {
  canonicalEqual,
  canonicalHash,
  decodePlan,
  exactFence,
  failure,
  iso,
  lockAttempt,
  lockPublication,
  mapAttempt,
  success,
  type AttemptRow,
  type PublicationRow,
} from './shared';

const STATUS_ATTEMPT_LIMIT = 100;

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

export async function readStatus(
  transaction: WorkshopDatabaseTransaction,
  releasePublicationId: string,
): Promise<PublicationPersistenceResult<PublicationStatusRead>> {
  const [publication] = await transaction.select().from(
    workshopReleasePublicationLineage,
  ).where(eq(
    workshopReleasePublicationLineage.releasePublicationId,
    releasePublicationId,
  ));
  if (!publication) return failure('not_found');

  try {
    decodePersistedPublicationBuildPlan(
      publication.inputEnvelope,
      publication.inputHash,
    );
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

export async function prepareWorkflowDispatch(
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

export async function registerManualRetry(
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
    nextDispatchAt: sql`statement_timestamp()`,
    dispatchUpdatedAt: sql`statement_timestamp()`,
    createdAt: sql`statement_timestamp()`,
    updatedAt: sql`statement_timestamp()`,
  }).returning();
  if (!inserted) return failure('infrastructure');
  return success(Object.freeze({
    changed: true,
    preparation: dispatchPreparation(publication, inserted),
  }));
}

export async function recordWorkflowStarted(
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
    dispatchAcknowledgedAt: sql`coalesce(
      ${workshopPublicationAttempts.dispatchAcknowledgedAt},
      statement_timestamp()
    )`,
    nextDispatchAt: null,
    dispatchLeaseToken: null,
    dispatchLeaseExpiresAt: null,
    dispatchFailureEnvelope: null,
    dispatchFailureHash: null,
    dispatchUpdatedAt: sql`statement_timestamp()`,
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

export async function recordStartFailure(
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

export async function claimAttempt(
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
      dispatchAcknowledgedAt: sql`coalesce(
        ${workshopPublicationAttempts.dispatchAcknowledgedAt},
        statement_timestamp()
      )`,
      nextDispatchAt: null,
      dispatchLeaseToken: null,
      dispatchLeaseExpiresAt: null,
      dispatchFailureEnvelope: null,
      dispatchFailureHash: null,
      dispatchUpdatedAt: sql`statement_timestamp()`,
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

export async function renewLease(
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
