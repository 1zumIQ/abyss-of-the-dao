import 'server-only';

import { createHash } from 'node:crypto';

import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import {
  and,
  asc,
  eq,
  isNull,
  lte,
  or,
  sql,
} from 'drizzle-orm';
import { v7 as uuidV7 } from 'uuid';

import {
  publicationFailureCodec,
  publicationFailureDataSchemaV1,
} from '@/modules/publication/domain';
import {
  validationExecutionReportCodec,
  validationExecutionReportDataSchemaV1,
} from '@/modules/validation/domain';
import type { WorkshopDatabaseTransaction } from '@/platform/database/contract';
import {
  workshopPublicationAttempts,
  workshopValidationRulesets,
  workshopValidationRuns,
  workshopValidationSnapshots,
} from '@/platform/database/schema';
import {
  WORKSHOP_WORKFLOW_DISPATCH_LEASE_SECONDS,
  WORKSHOP_WORKFLOW_DISPATCH_WAKE_INTERVAL_SECONDS,
} from '@/platform/maintenance';

import {
  workshopWorkflowDispatchFailureCodec,
  type WorkshopWorkflowDispatchFailure,
  type WorkshopWorkflowDispatchWork,
} from './contract';

export type WorkshopWorkflowDispatchClaim = Readonly<{
  work: WorkshopWorkflowDispatchWork;
  leaseToken: string;
  dispatchAttemptCount: number;
  createdAt: Date;
  deadlineAt: Date | null;
}>;

export type WorkshopWorkflowDispatchReconciliation = Readonly<{
  work: WorkshopWorkflowDispatchWork;
  workflowRunId: string;
  dispatchAttemptCount: number;
  acknowledgedAt: Date;
  deadlineAt: Date | null;
}>;

export type WorkshopWorkflowDispatchBacklog = Readonly<{
  oldestDueAgeSeconds: number;
  oldestAcknowledgedUnclaimedAgeSeconds: number;
  hasMore: boolean;
}>;

export type WorkshopWorkflowDispatchAcknowledgement =
  | Readonly<{ status: 'acknowledged' }>
  | Readonly<{ status: 'lost' }>;

export interface WorkshopWorkflowDispatchPersistence<Transaction> {
  claimValidation(
    transaction: Transaction,
    input: Readonly<{ validationRunId: string | null; limit: number }>,
  ): Promise<readonly WorkshopWorkflowDispatchClaim[]>;
  claimPublication(
    transaction: Transaction,
    input: Readonly<{ releasePublicationId: string | null; limit: number }>,
  ): Promise<readonly WorkshopWorkflowDispatchClaim[]>;
  acknowledge(
    transaction: Transaction,
    claim: WorkshopWorkflowDispatchClaim,
    workflowRunId: string,
  ): Promise<WorkshopWorkflowDispatchAcknowledgement>;
  retry(
    transaction: Transaction,
    claim: WorkshopWorkflowDispatchClaim,
    failure: WorkshopWorkflowDispatchFailure,
    delaySeconds: number,
  ): Promise<boolean>;
  failValidation(
    transaction: Transaction,
    claim: WorkshopWorkflowDispatchClaim,
    failure: WorkshopWorkflowDispatchFailure,
  ): Promise<boolean>;
  failPublication(
    transaction: Transaction,
    claim: WorkshopWorkflowDispatchClaim,
    failure: WorkshopWorkflowDispatchFailure,
  ): Promise<boolean>;
  readReconciliationCandidates(
    transaction: Transaction,
    limit: number,
  ): Promise<readonly WorkshopWorkflowDispatchReconciliation[]>;
  rescheduleAcknowledged(
    transaction: Transaction,
    candidate: WorkshopWorkflowDispatchReconciliation,
    failure: WorkshopWorkflowDispatchFailure,
    delaySeconds: number,
  ): Promise<boolean>;
  readBacklog(
    transaction: Transaction,
  ): Promise<WorkshopWorkflowDispatchBacklog>;
}

async function failValidation(
  transaction: WorkshopDatabaseTransaction,
  claim: WorkshopWorkflowDispatchClaim,
  failure: WorkshopWorkflowDispatchFailure,
): Promise<boolean> {
  if (claim.work.kind !== 'validation') return false;
  const [lineage] = await transaction.select({
    validationRunId: workshopValidationRuns.validationRunId,
    snapshotId: workshopValidationRuns.snapshotId,
    rulesetVersion: workshopValidationRuns.rulesetVersion,
    draftId: workshopValidationSnapshots.draftId,
    revision: workshopValidationSnapshots.revision,
    sourceDraftHash: workshopValidationSnapshots.sourceDraftHash,
    snapshotHash: workshopValidationSnapshots.snapshotHash,
    catalogHash: sql<string>`${workshopValidationSnapshots.contentEnvelope}
      #>> '{data,catalogHash}'`,
    rulesetManifestHash: workshopValidationRulesets.manifestHash,
  }).from(workshopValidationRuns).innerJoin(
    workshopValidationSnapshots,
    eq(workshopValidationSnapshots.snapshotId, workshopValidationRuns.snapshotId),
  ).innerJoin(
    workshopValidationRulesets,
    eq(
      workshopValidationRulesets.rulesetVersion,
      workshopValidationRuns.rulesetVersion,
    ),
  ).where(and(
    eq(workshopValidationRuns.validationRunId, claim.work.validationRunId),
    eq(workshopValidationRuns.status, 'queued'),
    isNull(workshopValidationRuns.workflowRunId),
    eq(workshopValidationRuns.dispatchLeaseToken, claim.leaseToken),
  )).limit(1);
  if (!lineage) return false;

  const terminalConfiguration = failure.classification === 'terminal_configuration'
    || failure.classification === 'terminal_contract';
  const report = validationExecutionReportCodec.encode(
    validationExecutionReportDataSchemaV1.parse({
      ...lineage,
      status: 'failed',
      failure: terminalConfiguration ? {
        code: 'runner_input_invalid',
        message: 'Validation Workflow configuration is invalid',
        retryable: false,
      } : {
        code: 'rule_execution_timed_out',
        message: 'Validation Workflow could not start before its deadline',
        retryable: true,
      },
    }),
  );
  const dispatchFailure = encodedDispatchFailure(failure);
  const [updated] = await transaction.update(workshopValidationRuns).set({
    status: 'failed',
    nextDispatchAt: null,
    dispatchLeaseToken: null,
    dispatchLeaseExpiresAt: null,
    dispatchFailureEnvelope: dispatchFailure.envelope,
    dispatchFailureHash: dispatchFailure.hash,
    dispatchUpdatedAt: sql`statement_timestamp()`,
    reportEnvelope: report,
    reportHash: canonicalHash(report),
    startedAt: sql`statement_timestamp()`,
    completedAt: sql`statement_timestamp()`,
    updatedAt: sql`statement_timestamp()`,
  }).where(and(
    eq(workshopValidationRuns.validationRunId, claim.work.validationRunId),
    eq(workshopValidationRuns.status, 'queued'),
    isNull(workshopValidationRuns.workflowRunId),
    eq(workshopValidationRuns.dispatchLeaseToken, claim.leaseToken),
  )).returning({ validationRunId: workshopValidationRuns.validationRunId });
  return updated !== undefined;
}

function canonicalHash(value: unknown): string {
  return createHash('sha256')
    .update(requireCanonicalJson(value), 'utf8')
    .digest('hex');
}

function encodedDispatchFailure(failure: WorkshopWorkflowDispatchFailure) {
  const envelope = workshopWorkflowDispatchFailureCodec.encode(failure);
  return Object.freeze({ envelope, hash: canonicalHash(envelope) });
}

const dispatchLeaseInterval = sql.raw(
  `interval '${WORKSHOP_WORKFLOW_DISPATCH_LEASE_SECONDS} seconds'`,
);
const reconciliationGraceInterval = sql.raw(
  `interval '${WORKSHOP_WORKFLOW_DISPATCH_WAKE_INTERVAL_SECONDS} seconds'`,
);

async function claimValidation(
  transaction: WorkshopDatabaseTransaction,
  input: Readonly<{ validationRunId: string | null; limit: number }>,
): Promise<readonly WorkshopWorkflowDispatchClaim[]> {
  const rows = await transaction.select({
    validationRunId: workshopValidationRuns.validationRunId,
    dispatchAttemptCount: workshopValidationRuns.dispatchAttemptCount,
    createdAt: workshopValidationRuns.createdAt,
    deadlineAt: workshopValidationRuns.deadlineAt,
  }).from(workshopValidationRuns).where(and(
    eq(workshopValidationRuns.status, 'queued'),
    isNull(workshopValidationRuns.workflowRunId),
    lte(workshopValidationRuns.nextDispatchAt, sql`statement_timestamp()`),
    or(
      isNull(workshopValidationRuns.dispatchLeaseExpiresAt),
      lte(
        workshopValidationRuns.dispatchLeaseExpiresAt,
        sql`statement_timestamp()`,
      ),
    ),
    input.validationRunId === null
      ? undefined
      : eq(workshopValidationRuns.validationRunId, input.validationRunId),
  )).orderBy(
    asc(workshopValidationRuns.nextDispatchAt),
    asc(workshopValidationRuns.createdAt),
    asc(workshopValidationRuns.validationRunId),
  ).limit(input.limit).for('update', { skipLocked: true });

  const claimed: WorkshopWorkflowDispatchClaim[] = [];
  for (const row of rows) {
    const leaseToken = uuidV7();
    const [updated] = await transaction.update(workshopValidationRuns).set({
      dispatchAttemptCount: sql`${workshopValidationRuns.dispatchAttemptCount} + 1`,
      dispatchLeaseToken: leaseToken,
      dispatchLeaseExpiresAt: sql`statement_timestamp() + ${dispatchLeaseInterval}`,
      dispatchUpdatedAt: sql`statement_timestamp()`,
    }).where(and(
      eq(workshopValidationRuns.validationRunId, row.validationRunId),
      eq(workshopValidationRuns.status, 'queued'),
      isNull(workshopValidationRuns.workflowRunId),
      or(
        isNull(workshopValidationRuns.dispatchLeaseExpiresAt),
        lte(
          workshopValidationRuns.dispatchLeaseExpiresAt,
          sql`statement_timestamp()`,
        ),
      ),
    )).returning({
      dispatchAttemptCount: workshopValidationRuns.dispatchAttemptCount,
    });
    if (!updated) continue;
    claimed.push(Object.freeze({
      work: Object.freeze({
        kind: 'validation' as const,
        validationRunId: row.validationRunId,
      }),
      leaseToken,
      dispatchAttemptCount: updated.dispatchAttemptCount,
      createdAt: row.createdAt,
      deadlineAt: row.deadlineAt,
    }));
  }
  return Object.freeze(claimed);
}

async function claimPublication(
  transaction: WorkshopDatabaseTransaction,
  input: Readonly<{ releasePublicationId: string | null; limit: number }>,
): Promise<readonly WorkshopWorkflowDispatchClaim[]> {
  const rows = await transaction.select({
    attemptId: workshopPublicationAttempts.attemptId,
    releasePublicationId: workshopPublicationAttempts.releasePublicationId,
    dispatchAttemptCount: workshopPublicationAttempts.dispatchAttemptCount,
    createdAt: workshopPublicationAttempts.createdAt,
  }).from(workshopPublicationAttempts).where(and(
    eq(workshopPublicationAttempts.status, 'pending'),
    isNull(workshopPublicationAttempts.workflowRunId),
    lte(workshopPublicationAttempts.nextDispatchAt, sql`statement_timestamp()`),
    or(
      isNull(workshopPublicationAttempts.dispatchLeaseExpiresAt),
      lte(
        workshopPublicationAttempts.dispatchLeaseExpiresAt,
        sql`statement_timestamp()`,
      ),
    ),
    input.releasePublicationId === null
      ? undefined
      : eq(
          workshopPublicationAttempts.releasePublicationId,
          input.releasePublicationId,
        ),
  )).orderBy(
    asc(workshopPublicationAttempts.nextDispatchAt),
    asc(workshopPublicationAttempts.createdAt),
    asc(workshopPublicationAttempts.attemptId),
  ).limit(input.limit).for('update', { skipLocked: true });

  const claimed: WorkshopWorkflowDispatchClaim[] = [];
  for (const row of rows) {
    const leaseToken = uuidV7();
    const [updated] = await transaction.update(workshopPublicationAttempts).set({
      dispatchAttemptCount: sql`${workshopPublicationAttempts.dispatchAttemptCount} + 1`,
      dispatchLeaseToken: leaseToken,
      dispatchLeaseExpiresAt: sql`statement_timestamp() + ${dispatchLeaseInterval}`,
      dispatchUpdatedAt: sql`statement_timestamp()`,
    }).where(and(
      eq(workshopPublicationAttempts.attemptId, row.attemptId),
      eq(workshopPublicationAttempts.status, 'pending'),
      isNull(workshopPublicationAttempts.workflowRunId),
      or(
        isNull(workshopPublicationAttempts.dispatchLeaseExpiresAt),
        lte(
          workshopPublicationAttempts.dispatchLeaseExpiresAt,
          sql`statement_timestamp()`,
        ),
      ),
    )).returning({
      dispatchAttemptCount: workshopPublicationAttempts.dispatchAttemptCount,
    });
    if (!updated) continue;
    claimed.push(Object.freeze({
      work: Object.freeze({
        kind: 'publication' as const,
        releasePublicationId: row.releasePublicationId,
        attemptId: row.attemptId,
      }),
      leaseToken,
      dispatchAttemptCount: updated.dispatchAttemptCount,
      createdAt: row.createdAt,
      deadlineAt: null,
    }));
  }
  return Object.freeze(claimed);
}

async function acknowledge(
  transaction: WorkshopDatabaseTransaction,
  claim: WorkshopWorkflowDispatchClaim,
  workflowRunId: string,
): Promise<WorkshopWorkflowDispatchAcknowledgement> {
  if (claim.work.kind === 'validation') {
    const [updated] = await transaction.update(workshopValidationRuns).set({
      workflowRunId,
      dispatchAcknowledgedAt: sql`coalesce(
        ${workshopValidationRuns.dispatchAcknowledgedAt},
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
      eq(workshopValidationRuns.validationRunId, claim.work.validationRunId),
      eq(workshopValidationRuns.status, 'queued'),
      isNull(workshopValidationRuns.workflowRunId),
      eq(workshopValidationRuns.dispatchLeaseToken, claim.leaseToken),
      sql`${workshopValidationRuns.dispatchLeaseExpiresAt} > statement_timestamp()`,
    )).returning({ validationRunId: workshopValidationRuns.validationRunId });
    return Object.freeze({ status: updated ? 'acknowledged' : 'lost' });
  }

  const [updated] = await transaction.update(workshopPublicationAttempts).set({
    workflowRunId,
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
    eq(workshopPublicationAttempts.attemptId, claim.work.attemptId),
    eq(workshopPublicationAttempts.status, 'pending'),
    isNull(workshopPublicationAttempts.workflowRunId),
    eq(workshopPublicationAttempts.dispatchLeaseToken, claim.leaseToken),
    sql`${workshopPublicationAttempts.dispatchLeaseExpiresAt} > statement_timestamp()`,
  )).returning({ attemptId: workshopPublicationAttempts.attemptId });
  return Object.freeze({ status: updated ? 'acknowledged' : 'lost' });
}

async function retry(
  transaction: WorkshopDatabaseTransaction,
  claim: WorkshopWorkflowDispatchClaim,
  failure: WorkshopWorkflowDispatchFailure,
  delaySeconds: number,
): Promise<boolean> {
  const encoded = encodedDispatchFailure(failure);
  const retryInterval = sql.raw(`interval '${Math.max(1, delaySeconds)} seconds'`);
  if (claim.work.kind === 'validation') {
    const [updated] = await transaction.update(workshopValidationRuns).set({
      nextDispatchAt: sql`least(
        ${workshopValidationRuns.deadlineAt},
        statement_timestamp() + ${retryInterval}
      )`,
      dispatchLeaseToken: null,
      dispatchLeaseExpiresAt: null,
      dispatchFailureEnvelope: encoded.envelope,
      dispatchFailureHash: encoded.hash,
      dispatchUpdatedAt: sql`statement_timestamp()`,
      updatedAt: sql`statement_timestamp()`,
    }).where(and(
      eq(workshopValidationRuns.validationRunId, claim.work.validationRunId),
      eq(workshopValidationRuns.status, 'queued'),
      isNull(workshopValidationRuns.workflowRunId),
      eq(workshopValidationRuns.dispatchLeaseToken, claim.leaseToken),
    )).returning({ validationRunId: workshopValidationRuns.validationRunId });
    return updated !== undefined;
  }

  const [updated] = await transaction.update(workshopPublicationAttempts).set({
    nextDispatchAt: sql`statement_timestamp() + ${retryInterval}`,
    dispatchLeaseToken: null,
    dispatchLeaseExpiresAt: null,
    dispatchFailureEnvelope: encoded.envelope,
    dispatchFailureHash: encoded.hash,
    dispatchUpdatedAt: sql`statement_timestamp()`,
    updatedAt: sql`statement_timestamp()`,
  }).where(and(
    eq(workshopPublicationAttempts.attemptId, claim.work.attemptId),
    eq(workshopPublicationAttempts.status, 'pending'),
    isNull(workshopPublicationAttempts.workflowRunId),
    eq(workshopPublicationAttempts.dispatchLeaseToken, claim.leaseToken),
  )).returning({ attemptId: workshopPublicationAttempts.attemptId });
  return updated !== undefined;
}

async function failPublication(
  transaction: WorkshopDatabaseTransaction,
  claim: WorkshopWorkflowDispatchClaim,
  failure: WorkshopWorkflowDispatchFailure,
): Promise<boolean> {
  if (claim.work.kind !== 'publication') return false;
  const dispatchFailure = encodedDispatchFailure(failure);
  const executionFailure = publicationFailureCodec.encode(
    publicationFailureDataSchemaV1.parse({
      code: 'PUBLICATION_WORKFLOW_START_FAILED',
      classification: 'workflow_start',
      retryable: false,
      safeMessage: 'Publication Workflow configuration is invalid',
    }),
  );
  const [updated] = await transaction.update(workshopPublicationAttempts).set({
    status: 'failed',
    nextDispatchAt: null,
    dispatchLeaseToken: null,
    dispatchLeaseExpiresAt: null,
    dispatchFailureEnvelope: dispatchFailure.envelope,
    dispatchFailureHash: dispatchFailure.hash,
    dispatchUpdatedAt: sql`statement_timestamp()`,
    failureEnvelope: executionFailure,
    failureHash: canonicalHash(executionFailure),
    finishedAt: sql`statement_timestamp()`,
    updatedAt: sql`statement_timestamp()`,
  }).where(and(
    eq(workshopPublicationAttempts.attemptId, claim.work.attemptId),
    eq(workshopPublicationAttempts.status, 'pending'),
    isNull(workshopPublicationAttempts.workflowRunId),
    eq(workshopPublicationAttempts.dispatchLeaseToken, claim.leaseToken),
  )).returning({ attemptId: workshopPublicationAttempts.attemptId });
  return updated !== undefined;
}

async function readReconciliationCandidates(
  transaction: WorkshopDatabaseTransaction,
  limit: number,
): Promise<readonly WorkshopWorkflowDispatchReconciliation[]> {
  const perKindLimit = Math.max(1, Math.ceil(limit / 2));
  const [validationRows, publicationRows] = await Promise.all([
    transaction.select({
      validationRunId: workshopValidationRuns.validationRunId,
      workflowRunId: workshopValidationRuns.workflowRunId,
      dispatchAttemptCount: workshopValidationRuns.dispatchAttemptCount,
      acknowledgedAt: workshopValidationRuns.dispatchAcknowledgedAt,
      deadlineAt: workshopValidationRuns.deadlineAt,
    }).from(workshopValidationRuns).where(and(
      eq(workshopValidationRuns.status, 'queued'),
      sql`${workshopValidationRuns.workflowRunId} is not null`,
      sql`${workshopValidationRuns.dispatchAcknowledgedAt} is not null`,
      lte(
        workshopValidationRuns.dispatchAcknowledgedAt,
        sql`statement_timestamp() - ${reconciliationGraceInterval}`,
      ),
    )).orderBy(
      asc(workshopValidationRuns.dispatchAcknowledgedAt),
      asc(workshopValidationRuns.validationRunId),
    ).limit(perKindLimit),
    transaction.select({
      attemptId: workshopPublicationAttempts.attemptId,
      releasePublicationId: workshopPublicationAttempts.releasePublicationId,
      workflowRunId: workshopPublicationAttempts.workflowRunId,
      dispatchAttemptCount: workshopPublicationAttempts.dispatchAttemptCount,
      acknowledgedAt: workshopPublicationAttempts.dispatchAcknowledgedAt,
    }).from(workshopPublicationAttempts).where(and(
      eq(workshopPublicationAttempts.status, 'pending'),
      sql`${workshopPublicationAttempts.workflowRunId} is not null`,
      sql`${workshopPublicationAttempts.dispatchAcknowledgedAt} is not null`,
      lte(
        workshopPublicationAttempts.dispatchAcknowledgedAt,
        sql`statement_timestamp() - ${reconciliationGraceInterval}`,
      ),
    )).orderBy(
      asc(workshopPublicationAttempts.dispatchAcknowledgedAt),
      asc(workshopPublicationAttempts.attemptId),
    ).limit(perKindLimit),
  ]);

  const candidates: WorkshopWorkflowDispatchReconciliation[] = [];
  for (const row of validationRows) {
    if (row.workflowRunId === null || row.acknowledgedAt === null) continue;
    candidates.push(Object.freeze({
      work: Object.freeze({
        kind: 'validation' as const,
        validationRunId: row.validationRunId,
      }),
      workflowRunId: row.workflowRunId,
      dispatchAttemptCount: row.dispatchAttemptCount,
      acknowledgedAt: row.acknowledgedAt,
      deadlineAt: row.deadlineAt,
    }));
  }
  for (const row of publicationRows) {
    if (row.workflowRunId === null || row.acknowledgedAt === null) continue;
    candidates.push(Object.freeze({
      work: Object.freeze({
        kind: 'publication' as const,
        releasePublicationId: row.releasePublicationId,
        attemptId: row.attemptId,
      }),
      workflowRunId: row.workflowRunId,
      dispatchAttemptCount: row.dispatchAttemptCount,
      acknowledgedAt: row.acknowledgedAt,
      deadlineAt: null,
    }));
  }
  return Object.freeze(candidates.sort(
    (left, right) => left.acknowledgedAt.getTime() - right.acknowledgedAt.getTime(),
  ).slice(0, limit));
}

async function rescheduleAcknowledged(
  transaction: WorkshopDatabaseTransaction,
  candidate: WorkshopWorkflowDispatchReconciliation,
  failure: WorkshopWorkflowDispatchFailure,
  delaySeconds: number,
): Promise<boolean> {
  const encoded = encodedDispatchFailure(failure);
  const retryInterval = sql.raw(`interval '${Math.max(1, delaySeconds)} seconds'`);
  if (candidate.work.kind === 'validation') {
    const [updated] = await transaction.update(workshopValidationRuns).set({
      workflowRunId: null,
      nextDispatchAt: sql`least(
        ${workshopValidationRuns.deadlineAt},
        statement_timestamp() + ${retryInterval}
      )`,
      dispatchFailureEnvelope: encoded.envelope,
      dispatchFailureHash: encoded.hash,
      dispatchUpdatedAt: sql`statement_timestamp()`,
      updatedAt: sql`statement_timestamp()`,
    }).where(and(
      eq(
        workshopValidationRuns.validationRunId,
        candidate.work.validationRunId,
      ),
      eq(workshopValidationRuns.status, 'queued'),
      eq(workshopValidationRuns.workflowRunId, candidate.workflowRunId),
    )).returning({ validationRunId: workshopValidationRuns.validationRunId });
    return updated !== undefined;
  }

  const [updated] = await transaction.update(workshopPublicationAttempts).set({
    workflowRunId: null,
    nextDispatchAt: sql`statement_timestamp() + ${retryInterval}`,
    dispatchFailureEnvelope: encoded.envelope,
    dispatchFailureHash: encoded.hash,
    dispatchUpdatedAt: sql`statement_timestamp()`,
    updatedAt: sql`statement_timestamp()`,
  }).where(and(
    eq(workshopPublicationAttempts.attemptId, candidate.work.attemptId),
    eq(workshopPublicationAttempts.status, 'pending'),
    eq(workshopPublicationAttempts.workflowRunId, candidate.workflowRunId),
  )).returning({ attemptId: workshopPublicationAttempts.attemptId });
  return updated !== undefined;
}

async function readBacklog(
  transaction: WorkshopDatabaseTransaction,
): Promise<WorkshopWorkflowDispatchBacklog> {
  const [validationDue, publicationDue, validationAck, publicationAck] =
    await Promise.all([
      transaction.select({
        age: sql<number>`coalesce(extract(epoch from (
          statement_timestamp() - min(${workshopValidationRuns.nextDispatchAt})
        )), 0)::double precision`,
        count: sql<number>`count(*)::integer`,
      }).from(workshopValidationRuns).where(and(
        eq(workshopValidationRuns.status, 'queued'),
        isNull(workshopValidationRuns.workflowRunId),
        lte(workshopValidationRuns.nextDispatchAt, sql`statement_timestamp()`),
      )),
      transaction.select({
        age: sql<number>`coalesce(extract(epoch from (
          statement_timestamp() - min(${workshopPublicationAttempts.nextDispatchAt})
        )), 0)::double precision`,
        count: sql<number>`count(*)::integer`,
      }).from(workshopPublicationAttempts).where(and(
        eq(workshopPublicationAttempts.status, 'pending'),
        isNull(workshopPublicationAttempts.workflowRunId),
        lte(workshopPublicationAttempts.nextDispatchAt, sql`statement_timestamp()`),
      )),
      transaction.select({
        age: sql<number>`coalesce(extract(epoch from (
          statement_timestamp() - min(${workshopValidationRuns.dispatchAcknowledgedAt})
        )), 0)::double precision`,
        count: sql<number>`count(*)::integer`,
      }).from(workshopValidationRuns).where(and(
        eq(workshopValidationRuns.status, 'queued'),
        sql`${workshopValidationRuns.workflowRunId} is not null`,
      )),
      transaction.select({
        age: sql<number>`coalesce(extract(epoch from (
          statement_timestamp() - min(${workshopPublicationAttempts.dispatchAcknowledgedAt})
        )), 0)::double precision`,
        count: sql<number>`count(*)::integer`,
      }).from(workshopPublicationAttempts).where(and(
        eq(workshopPublicationAttempts.status, 'pending'),
        sql`${workshopPublicationAttempts.workflowRunId} is not null`,
      )),
    ]);

  const dueRows = [validationDue[0], publicationDue[0]];
  const acknowledgedRows = [validationAck[0], publicationAck[0]];
  return Object.freeze({
    oldestDueAgeSeconds: Math.max(0, ...dueRows.map((row) => Number(row?.age ?? 0))),
    oldestAcknowledgedUnclaimedAgeSeconds: Math.max(
      0,
      ...acknowledgedRows.map((row) => Number(row?.age ?? 0)),
    ),
    hasMore: [...dueRows, ...acknowledgedRows].some(
      (row) => Number(row?.count ?? 0) > 0,
    ),
  });
}

export function createDrizzleWorkshopWorkflowDispatchPersistence():
WorkshopWorkflowDispatchPersistence<WorkshopDatabaseTransaction> {
  return Object.freeze({
    claimValidation,
    claimPublication,
    acknowledge,
    retry,
    failValidation,
    failPublication,
    readReconciliationCandidates,
    rescheduleAcknowledged,
    readBacklog,
  });
}
