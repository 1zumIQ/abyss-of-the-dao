import 'server-only';
import { safeCanonicalJsonEquals } from '@daoyuan/schema/canonical-json';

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
  WORKSHOP_PUBLICATION_STATUS_MAX_ATTEMPTS,
  workshopPublicationOperationSchema,
} from '@daoyuan/publication/domain/browser-transport';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import type { WorkshopActor } from '@daoyuan/workshop-governance/identity/domain';
import {
  workshopPackageAuditEvents,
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
import * as Effect from 'effect/Effect';
import { awaitPort } from '@daoyuan/effect-kit/ports';
import {
  decodePersistedPublicationFailure,
} from '../canonical';
import { requirePublicationReviewAccess } from '../publication-review-authorization';
import type { PublicationRegistryHandoff } from '../registry-handoff';
import {
  decodePlan,
  exactFence,
  failure,
  lockAttempt,
  lockPublication,
  lockPublicationState,
  mapAttempt,
  success,
  type AttemptRow,
} from './shared';

export const listOperations = Effect.fn('publication.list-operations')(function* (
  transaction: WorkshopDatabaseTransaction,
  input: PublicationOperationsReadQuery,
): Effect.fn.Return<PublicationPersistenceResult<PublicationOperationsRead>, unknown> {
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

  const rows = yield* awaitPort(transaction.select({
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
  ).limit(input.query.limit + 1));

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
});

/** The status projection reads the aggregate's state and identity, never its frozen plan. */
const publicationStatusColumns = {
  status: workshopReleasePublicationLineage.status,
  activeAttemptId: workshopReleasePublicationLineage.activeAttemptId,
  packageId: workshopReleasePublicationLineage.packageId,
  version: workshopReleasePublicationLineage.version,
  createdAt: workshopReleasePublicationLineage.createdAt,
};

export const readStatus = Effect.fn('publication.read-status')(function* (
  transaction: WorkshopDatabaseTransaction,
  releasePublicationId: string,
): Effect.fn.Return<PublicationPersistenceResult<PublicationStatusRead>, unknown> {
  const [publication] = yield* awaitPort(transaction.select(publicationStatusColumns).from(
    workshopReleasePublicationLineage,
  ).where(eq(
    workshopReleasePublicationLineage.releasePublicationId,
    releasePublicationId,
  )));
  if (!publication) return failure('not_found');

  // Database failures must reach the caller as infrastructure failures, rather
  // than being misclassified as corrupt persisted data by the decoder below.
  const [[attemptTotal], attemptRows, [release], [activity]] = yield* Effect.all([awaitPort(transaction.select({ value: count() }).from(workshopPublicationAttempts).where(eq(
      workshopPublicationAttempts.releasePublicationId,
      releasePublicationId,
    ))), awaitPort(transaction.select().from(workshopPublicationAttempts).where(eq(
      workshopPublicationAttempts.releasePublicationId,
      releasePublicationId,
    )).orderBy(desc(workshopPublicationAttempts.createdAt), desc(
      workshopPublicationAttempts.attemptId,
    )).limit(WORKSHOP_PUBLICATION_STATUS_MAX_ATTEMPTS)), awaitPort(transaction.select({ releaseId: workshopPackageReleases.releaseId }).from(
      workshopPackageReleases,
    ).where(eq(workshopPackageReleases.releasePublicationId, releasePublicationId))), awaitPort(transaction.select({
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
    )))], { concurrency: 'unbounded' });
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
      createdAt: publication.createdAt.toISOString(),
      updatedAt: projection.updatedAt,
    }));
  } catch (cause) {
    return failure('data_integrity', cause);
  }
});

/**
 * A reviewer's recovery from a terminal (non-retryable) failure. It names the
 * failed attempt it acknowledges, so a stale view cannot recover another one.
 */
type RegisterTerminalPublicationRecoveryRecord = PublicationFence & Readonly<{
  terminalAttemptId: string;
  auditEventId: string;
}>;

/** Event type of the package audit row a terminal recovery writes. */
const PUBLICATION_TERMINAL_RECOVERY_AUDIT_EVENT = 'publication_terminal_recovery_registered';

type TerminalRecovery = Omit<RegisterTerminalPublicationRecoveryRecord, keyof PublicationFence>;

/**
 * Inserts one reviewer-initiated attempt after the latest attempt failed.
 * A retry follows a retryable failure. A terminal recovery follows the named
 * non-retryable failure and is audited. Either keeps the failed attempt, the
 * frozen plan and the approval; the new attempt re-runs every verification.
 */
const registerFollowUpAttempt = Effect.fn('publication.register-follow-up-attempt')(function* (
  transaction: WorkshopDatabaseTransaction,
  actor: WorkshopActor,
  record: PublicationFence,
  recovery: TerminalRecovery | null,
): Effect.fn.Return<PublicationPersistenceResult<RegisterManualPublicationRetryResult>, unknown> {
  let auditPackageRecordId: string | null = null;
  if (recovery !== null) {
    // The audit row references the package. Finalization and deletion lock the
    // package before the publication, so take that reference first.
    const [address] = yield* awaitPort(transaction.select({
      packageRecordId: workshopReleasePublications.packageRecordId,
    }).from(workshopReleasePublications).where(eq(
      workshopReleasePublications.releasePublicationId,
      record.releasePublicationId,
    )));
    if (!address) return failure('not_found');
    const [lockedPackage] = yield* awaitPort(transaction.select({
      packageRecordId: workshopPackages.packageRecordId,
    }).from(workshopPackages).where(eq(
      workshopPackages.packageRecordId,
      address.packageRecordId,
    )).for('key share'));
    if (!lockedPackage) return failure('not_found');
    auditPackageRecordId = lockedPackage.packageRecordId;
  }
  const publication = yield* lockPublication(transaction, record.releasePublicationId);
  if (!publication) return failure('not_found');
  requirePublicationReviewAccess(actor, publication.packageId);
  if (auditPackageRecordId !== null && publication.packageRecordId !== auditPackageRecordId) {
    return failure('data_integrity');
  }
  try {
    decodePlan(publication);
  } catch (cause) {
    return failure('data_integrity', cause);
  }

  const [existing] = yield* awaitPort(transaction.select().from(
    workshopPublicationAttempts,
  ).where(eq(
    workshopPublicationAttempts.attemptId,
    record.attemptId,
  )).for('update'));
  if (existing) {
    if (
      existing.releasePublicationId !== record.releasePublicationId
      || existing.reason !== 'manual_retry'
      || existing.initiatedByProfileId !== actor.profileId
    ) return failure('state_conflict');
    return success({ changed: false });
  }
  if (!['pending', 'failed'].includes(publication.status)) return failure('state_conflict');
  const [latest] = yield* awaitPort(transaction.select().from(workshopPublicationAttempts).where(
    eq(workshopPublicationAttempts.releasePublicationId, record.releasePublicationId),
  ).orderBy(desc(workshopPublicationAttempts.createdAt), desc(workshopPublicationAttempts.attemptId))
    .limit(1).for('update'));
  if (latest?.status !== 'failed') return failure('state_conflict');
  let retryable: boolean | undefined;
  try {
    retryable = mapAttempt(latest).failure?.data.retryable;
  } catch (cause) {
    return failure('data_integrity', cause);
  }
  const admitted = recovery === null
    ? retryable === true
    : retryable === false && latest.attemptId === recovery.terminalAttemptId;
  if (!admitted) return failure('state_conflict');

  const [inserted] = yield* awaitPort(transaction.insert(workshopPublicationAttempts).values({
    attemptId: record.attemptId,
    releasePublicationId: record.releasePublicationId,
    reason: 'manual_retry',
    initiatedByProfileId: actor.profileId,
    status: 'pending',
    createdAt: sql`statement_timestamp()`,
    updatedAt: sql`statement_timestamp()`,
  }).returning({ attemptId: workshopPublicationAttempts.attemptId }));
  if (!inserted) return failure('infrastructure');
  if (recovery !== null && auditPackageRecordId !== null) {
    yield* awaitPort(transaction.insert(workshopPackageAuditEvents).values({
      eventId: recovery.auditEventId,
      packageRecordId: auditPackageRecordId,
      eventType: PUBLICATION_TERMINAL_RECOVERY_AUDIT_EVENT,
      actorProfileId: actor.profileId,
      detailsEnvelope: {
        schemaVersion: 1,
        data: {
          releasePublicationId: record.releasePublicationId,
          failedAttemptId: recovery.terminalAttemptId,
          attemptId: record.attemptId,
        },
      },
      occurredAt: sql`statement_timestamp()`,
    }));
  }
  return success({ changed: true });
});

export function registerManualRetry(
  transaction: WorkshopDatabaseTransaction,
  actor: WorkshopActor,
  record: PublicationFence,
): Effect.Effect<PublicationPersistenceResult<RegisterManualPublicationRetryResult>, unknown> {
  return registerFollowUpAttempt(transaction, actor, record, null);
}

export function registerTerminalRecovery(
  transaction: WorkshopDatabaseTransaction,
  actor: WorkshopActor,
  record: RegisterTerminalPublicationRecoveryRecord,
): Effect.Effect<PublicationPersistenceResult<RegisterManualPublicationRetryResult>, unknown> {
  const { terminalAttemptId, auditEventId, ...fence } = record;
  return registerFollowUpAttempt(transaction, actor, fence, { terminalAttemptId, auditEventId });
}

export const claimAttempt = Effect.fn('publication.claim-attempt')(function* (
  transaction: WorkshopDatabaseTransaction,
  record: PublicationFence,
): Effect.fn.Return<PublicationPersistenceResult<ClaimPublicationAttemptResult>, unknown> {
  const publication = yield* lockPublication(transaction, record.releasePublicationId);
  if (!publication) return failure('not_found');
  const attempt = yield* lockAttempt(transaction, record.releasePublicationId, record.attemptId);
  if (!attempt) return failure('not_found');
  if (publication.status === 'succeeded') {
    return success({
      status: 'terminal',
      publicationStatus: attempt.status === 'succeeded' ? 'succeeded' : 'terminated',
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
  ) return failure('fence_lost');

  try {
    decodePlan(publication);
  } catch (cause) {
    return failure('data_integrity', cause);
  }

  const [claimedAttempt] = yield* awaitPort(transaction.update(workshopPublicationAttempts).set({
    status: 'running',
    startedAt: sql`statement_timestamp()`,
    updatedAt: sql`statement_timestamp()`,
  }).where(and(
    eq(workshopPublicationAttempts.attemptId, record.attemptId),
    eq(workshopPublicationAttempts.status, 'pending'),
  )).returning());
  if (!claimedAttempt) return failure('fence_lost');
  const [claimedPublication] = yield* awaitPort(transaction.update(workshopReleasePublications).set({
    status: 'running',
    activeAttemptId: record.attemptId,
    updatedAt: sql`statement_timestamp()`,
  }).where(and(
    eq(workshopReleasePublications.releasePublicationId, record.releasePublicationId),
    inArray(workshopReleasePublications.status, ['pending', 'failed']),
    isNull(workshopReleasePublications.activeAttemptId),
  )).returning());
  if (!claimedPublication) throw new Error('Workshop publication claim lost its locked publication');
  return success({ status: 'acquired' });
});

export const readRegistryHandoffFence = Effect.fn('publication.read-registry-handoff-fence')(function* (
  transaction: WorkshopDatabaseTransaction,
  input: PublicationFence,
): Effect.fn.Return<PublicationPersistenceResult<PublicationFence>, unknown> {
  const parsed = publicationWorkflowInputDataSchemaV1.safeParse(input);
  if (!parsed.success) return failure('data_integrity');
  const { releasePublicationId, attemptId } = parsed.data;
  const [row] = yield* awaitPort(transaction.select({
    attemptId: workshopPublicationAttempts.attemptId,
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
  )));
  return row ? success(parsed.data) : failure('fence_lost');
});

export const assertCurrentAttempt = Effect.fn('publication.assert-current-attempt')(function* (
  transaction: WorkshopDatabaseTransaction,
  fence: PublicationFence,
): Effect.fn.Return<PublicationPersistenceResult<void>, unknown> {
  const publication = yield* lockPublicationState(transaction, fence.releasePublicationId);
  if (!publication) return failure('not_found');
  return exactFence(publication, fence) ? success(undefined) : failure('fence_lost');
});

export const recordFailure = Effect.fn('publication.record-failure')(function* (
  transaction: WorkshopDatabaseTransaction,
  record: RecordPublicationFailureRecord,
  registryHandoff: PublicationRegistryHandoff,
) {
  const publication = yield* lockPublicationState(transaction, record.releasePublicationId);
  if (!publication) return failure('not_found');
  const attempt = yield* lockAttempt(
    transaction,
    record.releasePublicationId,
    record.attemptId,
  );
  if (!attempt) return failure('not_found');
  if (attempt.status === 'failed') {
    const envelope = publicationFailureCodec.encode(record.failure);
    return safeCanonicalJsonEquals(attempt.failureEnvelope, envelope)
      ? success({ changed: false })
      : failure('fence_lost');
  }
  if (
    attempt.status !== record.attemptStatus
    || (attempt.status === 'running' && !exactFence(publication, record))
  ) return failure('fence_lost');
  // Under the publication lock Registry's preparation also takes: once
  // Registry accepted the release, its Queue owns the attempt's settlement.
  if ((yield* awaitPort(registryHandoff.readRequestId(transaction, record.releasePublicationId)))) {
    return failure('state_conflict');
  }
  return yield* settleLockedAttemptFailure(transaction, { ...attempt, status: attempt.status }, record.failure);
});

/** The publication and exact attempt must already be locked, in that order. */
export const settleLockedAttemptFailure = Effect.fn('publication.settle-locked-attempt-failure')(function* (
  transaction: WorkshopDatabaseTransaction,
  attempt: AttemptRow & { status: 'pending' | 'running' },
  cause: RecordPublicationFailureRecord['failure'],
): Effect.fn.Return<PublicationPersistenceResult<Readonly<{ changed: true }>>, unknown> {
  const envelope = publicationFailureCodec.encode(cause);
  const failureHash = canonicalJsonSha256(envelope);
  if (attempt.status === 'running') {
    const [released] = yield* awaitPort(transaction.update(workshopReleasePublications).set({
      status: 'failed',
      activeAttemptId: null,
      updatedAt: sql`statement_timestamp()`,
    }).where(and(
      eq(workshopReleasePublications.releasePublicationId, attempt.releasePublicationId),
      eq(workshopReleasePublications.status, 'running'),
      eq(workshopReleasePublications.activeAttemptId, attempt.attemptId),
    )).returning({ releasePublicationId: workshopReleasePublications.releasePublicationId }));
    if (!released) return failure('fence_lost');
  }
  const [failed] = yield* awaitPort(transaction.update(workshopPublicationAttempts).set({
    status: 'failed',
    failureEnvelope: envelope,
    failureHash,
    finishedAt: sql`statement_timestamp()`,
    updatedAt: sql`statement_timestamp()`,
  }).where(and(
    eq(workshopPublicationAttempts.attemptId, attempt.attemptId),
    eq(workshopPublicationAttempts.status, attempt.status),
  )).returning({ attemptId: workshopPublicationAttempts.attemptId }));
  if (!failed) throw new Error('Workshop publication failure lost its locked attempt');
  return success({ changed: true });
});
