import 'server-only';

import {
  and,
  count,
  desc,
  eq,
  inArray,
  isNull,
  lt,
  or,
  sql,
} from 'drizzle-orm';

import {
  publicationFailureCodec,
} from '@daoyuan/publication/domain/shared';
import {
  publicationWorkflowInputDataSchemaV1,
} from '@daoyuan/publication/domain';
import {
  projectVisiblePublicationState,
} from '@daoyuan/publication/domain/visible-state';
import {
  workshopPublicationOperationSchema,
} from '@daoyuan/publication/domain/browser-transport';
import type { WorkshopDatabaseTransaction } from '@daoyuan/workshop-governance/identity/server';
import type { WorkshopActor } from '@daoyuan/workshop-governance/identity/domain';
import {
  workshopPackageReleases,
  workshopPackages,
  workshopPublicationAttempts,
  workshopReleasePublicationLineage,
  workshopReleasePublications,
} from '@daoyuan/database/workshop/schema';

import type {
  ClaimPublicationAttemptResult,
  PublicationFence,
  PublicationOperationsRead,
  PublicationOperationsReadQuery,
  PublicationPersistenceResult,
  PublicationStatusRead,
  RecordPublicationFailureRecord,
  RegisterManualPublicationRetryResult,
} from '../persistence';
import { canonicalJsonSha256 } from '@daoyuan/schema/canonical-json-identity';
import {
  decodePersistedPublicationFailure,
} from '../canonical';
import { requirePublicationReviewAccess } from '../publication-review-authorization';
import {
  canonicalEqual,
  decodePlan,
  exactFence,
  failure,
  iso,
  lockAttempt,
  lockPublication,
  lockPublicationState,
  mapAttempt,
  readRegistryHandoffRequestId,
  success,
  type AttemptRow,
} from './shared';

const STATUS_ATTEMPT_LIMIT = 100;

export async function listOperations(
  transaction: WorkshopDatabaseTransaction,
  input: PublicationOperationsReadQuery,
): Promise<PublicationPersistenceResult<PublicationOperationsRead>> {
  const requestedTypes = input.query.packageType === 'all'
    ? input.allowedPackageTypes
    : input.allowedPackageTypes.filter((type) => type === input.query.packageType);
  if (requestedTypes.length === 0) return failure('not_found');

  const latestAttempt = transaction.selectDistinctOn([
    workshopPublicationAttempts.releasePublicationId,
  ], {
    releasePublicationId: workshopPublicationAttempts.releasePublicationId,
    attemptId: workshopPublicationAttempts.attemptId,
    status: workshopPublicationAttempts.status,
    updatedAt: workshopPublicationAttempts.updatedAt,
    failureEnvelope: workshopPublicationAttempts.failureEnvelope,
    failureHash: workshopPublicationAttempts.failureHash,
  }).from(workshopPublicationAttempts).orderBy(
    workshopPublicationAttempts.releasePublicationId,
    desc(workshopPublicationAttempts.createdAt),
    desc(workshopPublicationAttempts.attemptId),
  ).as('workshop_publication_operations_latest_attempt');
  const operationUpdatedAt = sql`greatest(
    ${workshopReleasePublications.updatedAt},
    ${latestAttempt.updatedAt}
  )`;
  const cursorUpdatedAt = input.query.cursor === null
    ? null
    : sql`${input.query.cursor.updatedAt}::timestamptz`;
  const cursorCondition = input.query.cursor === null || cursorUpdatedAt === null
    ? undefined
    : or(
        lt(operationUpdatedAt, cursorUpdatedAt),
        and(
          eq(operationUpdatedAt, cursorUpdatedAt),
          lt(
            workshopReleasePublications.releasePublicationId,
            input.query.cursor.releasePublicationId,
          ),
        ),
      );

  const rows = await transaction.select({
    releasePublicationId: workshopReleasePublications.releasePublicationId,
    packageId: workshopPackages.packageId,
    packageType: workshopPackages.type,
    version: workshopReleasePublications.version,
    aggregateStatus: workshopReleasePublications.status,
    activeAttemptId: workshopReleasePublications.activeAttemptId,
    createdAt: sql<string>`to_char(
      ${workshopReleasePublications.createdAt} at time zone 'UTC',
      'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'
    )`,
    activityUpdatedAt: sql<string>`to_char(
      ${operationUpdatedAt} at time zone 'UTC',
      'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'
    )`,
    latestAttemptId: latestAttempt.attemptId,
    latestAttemptStatus: latestAttempt.status,
    failureEnvelope: latestAttempt.failureEnvelope,
    failureHash: latestAttempt.failureHash,
  }).from(workshopReleasePublications).innerJoin(
    workshopPackages,
    eq(workshopPackages.packageRecordId, workshopReleasePublications.packageRecordId),
  ).innerJoin(
    latestAttempt,
    eq(
      latestAttempt.releasePublicationId,
      workshopReleasePublications.releasePublicationId,
    ),
  ).where(and(
    or(
      inArray(workshopReleasePublications.status, ['pending', 'running', 'failed']),
      inArray(latestAttempt.status, ['pending', 'running', 'failed']),
    ),
    inArray(workshopPackages.type, requestedTypes),
    cursorCondition,
  )).orderBy(
    desc(operationUpdatedAt),
    desc(workshopReleasePublications.releasePublicationId),
  ).limit(input.query.limit + 1);

  try {
    const items = rows.slice(0, input.query.limit).map((row) => {
      if ((row.failureEnvelope === null) !== (row.failureHash === null)) {
        throw new TypeError('Publication attempt failure identity is invalid');
      }
      const failure = row.failureEnvelope === null
        ? null
        : decodePersistedPublicationFailure(
            row.failureEnvelope,
            row.failureHash!,
          ).data;
      const projection = projectVisiblePublicationState({
        aggregateStatus: row.aggregateStatus,
        activeAttemptId: row.activeAttemptId,
        activityUpdatedAt: row.activityUpdatedAt,
        latestAttemptFailureRetryable: failure?.retryable ?? null,
        latestAttempt: {
          attemptId: row.latestAttemptId,
          status: row.latestAttemptStatus,
        },
      });
      if (
        projection.status !== 'failed'
        && failure !== null
      ) {
        throw new TypeError('Active publication operation cannot expose a failure');
      }
      return workshopPublicationOperationSchema.parse({
        releasePublicationId: row.releasePublicationId,
        latestAttemptId: row.latestAttemptId,
        packageId: row.packageId,
        packageType: row.packageType,
        version: row.version,
        status: projection.status,
        canRetry: projection.canRetry,
        failure: projection.status === 'failed' ? failure : null,
        createdAt: row.createdAt,
        updatedAt: projection.updatedAt,
      });
    });
    const last = items.at(-1);
    return success({
      items,
      nextCursor: rows.length > input.query.limit && last
        ? {
            updatedAt: last.updatedAt,
            releasePublicationId: last.releasePublicationId,
          }
        : null,
    });
  } catch (cause) {
    return failure('data_integrity', cause);
  }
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
    decodePlan(publication);
  } catch (cause) {
    return failure('data_integrity', cause);
  }
  // Database failures must reach the caller as infrastructure failures, rather
  // than being misclassified as corrupt persisted data by the decoder below.
  const [[attemptTotal], attemptRows, [release], [activity]] = await Promise.all([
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
      activityUpdatedAt: sql<string>`to_char(
        greatest(
          ${workshopReleasePublications.updatedAt},
          (
            select attempt.updated_at
            from workshop_publication_attempts attempt
            where attempt.release_publication_id = ${releasePublicationId}
            order by attempt.created_at desc, attempt.attempt_id desc
            limit 1
          )
        ) at time zone 'UTC',
        'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'
      )`,
    }).from(workshopReleasePublications).where(eq(
      workshopReleasePublications.releasePublicationId,
      releasePublicationId,
    )),
  ]);
  try {
    const latestAttemptRow = attemptRows.at(0);
    if (!latestAttemptRow) {
      throw new TypeError('Publication has no lifecycle attempt');
    }
    if (!activity?.activityUpdatedAt) {
      throw new TypeError('Publication has no latest attempt activity');
    }
    const attempts = Object.freeze([...attemptRows].reverse().map(mapAttempt));
    const latestAttempt = attempts.at(-1);
    if (!latestAttempt) {
      throw new TypeError('Publication has no mapped lifecycle attempt');
    }
    const projection = projectVisiblePublicationState({
      aggregateStatus: publication.status,
      activeAttemptId: publication.activeAttemptId,
      activityUpdatedAt: activity.activityUpdatedAt,
      latestAttemptFailureRetryable: latestAttempt.failure?.data.retryable ?? null,
      latestAttempt: {
        attemptId: latestAttemptRow.attemptId,
        status: latestAttemptRow.status,
      },
    });
    return success(Object.freeze({
      releasePublicationId,
      packageId: publication.packageId,
      version: publication.version,
      status: projection.status,
      canRetry: projection.canRetry,
      releaseId: release?.releaseId ?? null,
      attemptCount: attemptTotal?.value ?? attempts.length,
      attempts,
      createdAt: iso(publication.createdAt),
      updatedAt: projection.updatedAt,
    }));
  } catch (cause) {
    return failure('data_integrity', cause);
  }
}

export async function registerManualRetry(
  transaction: WorkshopDatabaseTransaction,
  actor: WorkshopActor,
  record: Pick<PublicationFence, 'releasePublicationId' | 'attemptId'>,
): Promise<PublicationPersistenceResult<RegisterManualPublicationRetryResult>> {
  const publication = await lockPublication(transaction, record.releasePublicationId);
  if (!publication) return failure('not_found');
  requirePublicationReviewAccess(actor, publication.packageId);
  try {
    decodePlan(publication);
  } catch (cause) {
    return failure('data_integrity', cause);
  }

  const [existing] = await transaction.select().from(
    workshopPublicationAttempts,
  ).where(eq(
    workshopPublicationAttempts.attemptId,
    record.attemptId,
  )).for('update');
  if (existing) {
    if (
      existing.releasePublicationId !== record.releasePublicationId
      || existing.reason !== 'manual_retry'
      || existing.initiatedByProfileId !== actor.profileId
    ) return failure('state_conflict');
    return success({ changed: false });
  }
  if (!['pending', 'failed'].includes(publication.status)) return failure('state_conflict');
  const [latest] = await transaction.select().from(workshopPublicationAttempts).where(
    eq(workshopPublicationAttempts.releasePublicationId, record.releasePublicationId),
  ).orderBy(desc(workshopPublicationAttempts.createdAt), desc(workshopPublicationAttempts.attemptId))
    .limit(1).for('update');
  if (latest?.status !== 'failed') return failure('state_conflict');
  try {
    if (!mapAttempt(latest).failure?.data.retryable) return failure('state_conflict');
  } catch (cause) {
    return failure('data_integrity', cause);
  }

  const [inserted] = await transaction.insert(workshopPublicationAttempts).values({
    attemptId: record.attemptId,
    releasePublicationId: record.releasePublicationId,
    reason: 'manual_retry',
    initiatedByProfileId: actor.profileId,
    status: 'pending',
    createdAt: sql`statement_timestamp()`,
    updatedAt: sql`statement_timestamp()`,
  }).returning({ attemptId: workshopPublicationAttempts.attemptId });
  if (!inserted) return failure('infrastructure');
  return success({ changed: true });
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
  const attempt = await lockAttempt(transaction, record.releasePublicationId, record.attemptId);
  if (!attempt) return failure('not_found');
  if (publication.status === 'succeeded') {
    return success({
      status: 'terminal',
      publicationStatus: attempt.status === 'succeeded' && attempt.workflowRunId === record.workflowRunId
        ? 'succeeded'
        : 'terminated',
    });
  }
  if (attempt.status === 'running') {
    return exactFence(publication, record)
      ? success({ status: 'acquired' })
      : failure('fence_lost');
  }
  if (attempt.status !== 'pending') {
    return success({ status: 'terminal', publicationStatus: 'terminated' });
  }
  if (
    !['pending', 'failed'].includes(publication.status)
    || publication.activeAttemptId !== null
    || attempt.workflowRunId !== null
  ) return failure('fence_lost');

  try {
    decodePlan(publication);
  } catch (cause) {
    return failure('data_integrity', cause);
  }

  const [claimedAttempt] = await transaction.update(workshopPublicationAttempts).set({
    status: 'running',
    workflowRunId: record.workflowRunId,
    startedAt: sql`statement_timestamp()`,
    updatedAt: sql`statement_timestamp()`,
  }).where(and(
    eq(workshopPublicationAttempts.attemptId, record.attemptId),
    eq(workshopPublicationAttempts.status, 'pending'),
    isNull(workshopPublicationAttempts.workflowRunId),
  )).returning();
  if (!claimedAttempt) return failure('fence_lost');
  const [claimedPublication] = await transaction.update(workshopReleasePublications).set({
    status: 'running',
    activeAttemptId: record.attemptId,
    updatedAt: sql`statement_timestamp()`,
  }).where(and(
    eq(workshopReleasePublications.releasePublicationId, record.releasePublicationId),
    inArray(workshopReleasePublications.status, ['pending', 'failed']),
    isNull(workshopReleasePublications.activeAttemptId),
  )).returning();
  if (!claimedPublication) throw new Error('Workshop publication claim lost its locked publication');
  return success({ status: 'acquired' });
}

export async function readRegistryHandoffFence(
  transaction: WorkshopDatabaseTransaction,
  input: Pick<PublicationFence, 'releasePublicationId' | 'attemptId'>,
): Promise<PublicationPersistenceResult<PublicationFence>> {
  const parsed = publicationWorkflowInputDataSchemaV1.safeParse(input);
  if (!parsed.success) return failure('data_integrity');
  const { releasePublicationId, attemptId } = parsed.data;
  const [row] = await transaction.select({
    workflowRunId: workshopPublicationAttempts.workflowRunId,
  }).from(workshopPublicationAttempts).innerJoin(
    workshopReleasePublications,
    eq(workshopReleasePublications.releasePublicationId, workshopPublicationAttempts.releasePublicationId),
  ).where(and(
    eq(workshopPublicationAttempts.releasePublicationId, releasePublicationId),
    eq(workshopPublicationAttempts.attemptId, attemptId),
    or(
      and(
        eq(workshopPublicationAttempts.status, 'running'),
        eq(workshopReleasePublications.status, 'running'),
        eq(workshopReleasePublications.activeAttemptId, attemptId),
      ),
      and(
        eq(workshopPublicationAttempts.status, 'succeeded'),
        eq(workshopReleasePublications.status, 'succeeded'),
      ),
    ),
  ));
  return row?.workflowRunId
    ? success({ ...parsed.data, workflowRunId: row.workflowRunId })
    : failure('fence_lost');
}

export async function assertCurrentAttempt(
  transaction: WorkshopDatabaseTransaction,
  fence: PublicationFence,
): Promise<PublicationPersistenceResult<void>> {
  const publication = await lockPublicationState(transaction, fence.releasePublicationId);
  if (!publication) return failure('not_found');
  return exactFence(publication, fence) ? success(undefined) : failure('fence_lost');
}

export async function recordFailure(
  transaction: WorkshopDatabaseTransaction,
  record: RecordPublicationFailureRecord,
) {
  const publication = await lockPublicationState(transaction, record.releasePublicationId);
  if (!publication) return failure('not_found');
  const attempt = await lockAttempt(
    transaction,
    record.releasePublicationId,
    record.attemptId,
  );
  if (!attempt) return failure('not_found');
  const expectedRunId = record.attemptStatus === 'pending' ? null : record.workflowRunId;
  if (attempt.workflowRunId !== expectedRunId) return failure('fence_lost');
  if (attempt.status === 'failed') {
    const envelope = publicationFailureCodec.encode(record.failure);
    return canonicalEqual(attempt.failureEnvelope, envelope)
      ? success({ changed: false })
      : failure('fence_lost');
  }
  if (
    attempt.status !== record.attemptStatus
    || (attempt.status === 'running' && !exactFence(publication, record))
  ) return failure('fence_lost');
  if (await readRegistryHandoffRequestId(transaction, record.releasePublicationId)) {
    return failure('state_conflict');
  }
  return settleLockedAttemptFailure(transaction, { ...attempt, status: attempt.status }, record.failure);
}

/** The publication and exact attempt must already be locked, in that order. */
export async function settleLockedAttemptFailure(
  transaction: WorkshopDatabaseTransaction,
  attempt: AttemptRow & { status: 'pending' | 'running' },
  cause: RecordPublicationFailureRecord['failure'],
): Promise<PublicationPersistenceResult<Readonly<{ changed: true }>>> {
  const envelope = publicationFailureCodec.encode(cause);
  const failureHash = canonicalJsonSha256(envelope);
  if (attempt.status === 'running') {
    const [released] = await transaction.update(workshopReleasePublications).set({
      status: 'failed',
      activeAttemptId: null,
      updatedAt: sql`statement_timestamp()`,
    }).where(and(
      eq(workshopReleasePublications.releasePublicationId, attempt.releasePublicationId),
      eq(workshopReleasePublications.status, 'running'),
      eq(workshopReleasePublications.activeAttemptId, attempt.attemptId),
    )).returning({ releasePublicationId: workshopReleasePublications.releasePublicationId });
    if (!released) return failure('fence_lost');
  }
  const [failed] = await transaction.update(workshopPublicationAttempts).set({
    status: 'failed',
    failureEnvelope: envelope,
    failureHash,
    finishedAt: sql`statement_timestamp()`,
    updatedAt: sql`statement_timestamp()`,
  }).where(and(
    eq(workshopPublicationAttempts.attemptId, attempt.attemptId),
    eq(workshopPublicationAttempts.status, attempt.status),
    attempt.workflowRunId === null
      ? isNull(workshopPublicationAttempts.workflowRunId)
      : eq(workshopPublicationAttempts.workflowRunId, attempt.workflowRunId),
  )).returning({ attemptId: workshopPublicationAttempts.attemptId });
  if (!failed) throw new Error('Workshop publication failure lost its locked attempt');
  return success({ changed: true });
}
