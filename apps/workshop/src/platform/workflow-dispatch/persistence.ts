import 'server-only';

import { createHash } from 'node:crypto';

import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import {
  and,
  asc,
  eq,
  isNotNull,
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
  validationSnapshotCodec,
} from '@/modules/validation/domain';
import type { WorkshopDatabaseTransaction } from '@/platform/database/contract';
import {
  workshopPublicationAttempts,
  workshopValidationRuns,
  workshopValidationSnapshots,
} from '@/platform/database/schema';
import {
  WORKSHOP_WORKFLOW_DISPATCH_LEASE_SECONDS,
} from '@/platform/workflow-dispatch/policy';

import {
  workshopWorkflowDispatchFailureCodec,
  type WorkshopWorkflowDispatchFailure,
  type WorkshopWorkflowDispatchWork,
} from './contract';

export type WorkshopWorkflowDispatchClaim = Readonly<{
  work: WorkshopWorkflowDispatchWork;
  leaseToken: string;
  expectedWorkflowRunId: string | null;
  deadlineAt: Date | null;
}>;

export type WorkshopWorkflowDispatchAcknowledgement =
  | Readonly<{ status: 'acknowledged' }>
  | Readonly<{ status: 'lost' }>;

export interface WorkshopWorkflowDispatchPersistence<Transaction> {
  claimValidation(
    transaction: Transaction,
    validationRunId: string,
  ): Promise<WorkshopWorkflowDispatchClaim | null>;
  claimPublication(
    transaction: Transaction,
    releasePublicationId: string,
  ): Promise<WorkshopWorkflowDispatchClaim | null>;
  acknowledge(
    transaction: Transaction,
    claim: WorkshopWorkflowDispatchClaim,
    workflowRunId: string,
  ): Promise<WorkshopWorkflowDispatchAcknowledgement>;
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

const acknowledgedHandoffInterval = dispatchLeaseInterval;

async function claimValidation(
  transaction: WorkshopDatabaseTransaction,
  validationRunId: string,
): Promise<WorkshopWorkflowDispatchClaim | null> {
  const leaseToken = uuidV7();
  const [claimed] = await transaction.update(workshopValidationRuns).set({
    dispatchAttemptCount: sql`${workshopValidationRuns.dispatchAttemptCount} + 1`,
    dispatchLeaseToken: leaseToken,
    dispatchLeaseExpiresAt: sql`statement_timestamp() + ${dispatchLeaseInterval}`,
    dispatchUpdatedAt: sql`statement_timestamp()`,
    updatedAt: sql`statement_timestamp()`,
  }).where(and(
    eq(workshopValidationRuns.validationRunId, validationRunId),
    eq(workshopValidationRuns.status, 'queued'),
    or(
      isNull(workshopValidationRuns.dispatchLeaseExpiresAt),
      lte(
        workshopValidationRuns.dispatchLeaseExpiresAt,
        sql`statement_timestamp()`,
      ),
    ),
    or(
      isNull(workshopValidationRuns.workflowRunId),
      and(
        isNotNull(workshopValidationRuns.workflowRunId),
        or(
          lte(
            workshopValidationRuns.dispatchAcknowledgedAt,
            sql`statement_timestamp() - ${acknowledgedHandoffInterval}`,
          ),
          lte(
            workshopValidationRuns.deadlineAt,
            sql`statement_timestamp()`,
          ),
        ),
      ),
    ),
  )).returning({
    deadlineAt: workshopValidationRuns.deadlineAt,
    expectedWorkflowRunId: workshopValidationRuns.workflowRunId,
  });
  if (!claimed) return null;
  return Object.freeze({
    work: Object.freeze({
      kind: 'validation' as const,
      validationRunId,
      dispatchId: leaseToken,
    }),
    leaseToken,
    expectedWorkflowRunId: claimed.expectedWorkflowRunId,
    deadlineAt: claimed.deadlineAt,
  });
}

async function claimPublication(
  transaction: WorkshopDatabaseTransaction,
  releasePublicationId: string,
): Promise<WorkshopWorkflowDispatchClaim | null> {
  const [row] = await transaction.select({
    attemptId: workshopPublicationAttempts.attemptId,
  }).from(workshopPublicationAttempts).where(and(
    eq(
      workshopPublicationAttempts.releasePublicationId,
      releasePublicationId,
    ),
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
  )).orderBy(
    asc(workshopPublicationAttempts.createdAt),
    asc(workshopPublicationAttempts.attemptId),
  ).limit(1).for('update', { skipLocked: true });
  if (!row) return null;

  const leaseToken = uuidV7();
  const [claimed] = await transaction.update(workshopPublicationAttempts).set({
    dispatchAttemptCount:
      sql`${workshopPublicationAttempts.dispatchAttemptCount} + 1`,
    dispatchLeaseToken: leaseToken,
    dispatchLeaseExpiresAt: sql`statement_timestamp() + ${dispatchLeaseInterval}`,
    dispatchUpdatedAt: sql`statement_timestamp()`,
    updatedAt: sql`statement_timestamp()`,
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
  )).returning({ attemptId: workshopPublicationAttempts.attemptId });
  if (!claimed) return null;
  return Object.freeze({
    work: Object.freeze({
      kind: 'publication' as const,
      releasePublicationId,
      attemptId: claimed.attemptId,
    }),
    leaseToken,
    expectedWorkflowRunId: null,
    deadlineAt: null,
  });
}

async function acknowledge(
  transaction: WorkshopDatabaseTransaction,
  claim: WorkshopWorkflowDispatchClaim,
  workflowRunId: string,
): Promise<WorkshopWorkflowDispatchAcknowledgement> {
  if (claim.work.kind === 'validation') {
    const [updated] = await transaction.update(workshopValidationRuns).set({
      workflowRunId,
      dispatchAcknowledgedAt: sql`statement_timestamp()`,
      dispatchLeaseToken: null,
      dispatchLeaseExpiresAt: null,
      dispatchUpdatedAt: sql`statement_timestamp()`,
      updatedAt: sql`statement_timestamp()`,
    }).where(and(
      eq(workshopValidationRuns.validationRunId, claim.work.validationRunId),
      eq(workshopValidationRuns.status, 'queued'),
      sql`${workshopValidationRuns.workflowRunId}
        is not distinct from ${claim.expectedWorkflowRunId}`,
      eq(workshopValidationRuns.dispatchLeaseToken, claim.leaseToken),
      sql`${workshopValidationRuns.dispatchLeaseExpiresAt}
        > statement_timestamp()`,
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
    sql`${workshopPublicationAttempts.dispatchLeaseExpiresAt}
      > statement_timestamp()`,
  )).returning({ attemptId: workshopPublicationAttempts.attemptId });
  return Object.freeze({ status: updated ? 'acknowledged' : 'lost' });
}

async function failValidation(
  transaction: WorkshopDatabaseTransaction,
  claim: WorkshopWorkflowDispatchClaim,
  failure: WorkshopWorkflowDispatchFailure,
): Promise<boolean> {
  if (claim.work.kind !== 'validation') return false;
  if (claim.expectedWorkflowRunId !== null) {
    const [released] = await transaction.update(workshopValidationRuns).set({
      dispatchLeaseToken: null,
      dispatchLeaseExpiresAt: null,
      dispatchUpdatedAt: sql`statement_timestamp()`,
      updatedAt: sql`statement_timestamp()`,
    }).where(and(
      eq(workshopValidationRuns.validationRunId, claim.work.validationRunId),
      eq(workshopValidationRuns.status, 'queued'),
      eq(
        workshopValidationRuns.workflowRunId,
        claim.expectedWorkflowRunId,
      ),
      eq(workshopValidationRuns.dispatchLeaseToken, claim.leaseToken),
      sql`${workshopValidationRuns.dispatchLeaseExpiresAt}
        > statement_timestamp()`,
      sql`${workshopValidationRuns.deadlineAt} > statement_timestamp()`,
    )).returning({ validationRunId: workshopValidationRuns.validationRunId });
    if (released) return true;
  }
  const [identity] = await transaction.select({
    snapshotId: workshopValidationRuns.snapshotId,
    contentEnvelope: workshopValidationSnapshots.contentEnvelope,
    payloadBytes: workshopValidationSnapshots.payloadBytes,
    snapshotHash: workshopValidationSnapshots.snapshotHash,
    packageRecordId: workshopValidationSnapshots.packageRecordId,
    workItemId: workshopValidationSnapshots.workItemId,
    draftId: workshopValidationSnapshots.draftId,
    revision: workshopValidationSnapshots.revision,
    sourceDraftHash: workshopValidationSnapshots.sourceDraftHash,
    rulesetVersion: workshopValidationRuns.rulesetVersion,
  }).from(workshopValidationRuns).innerJoin(
    workshopValidationSnapshots,
    eq(
      workshopValidationSnapshots.snapshotId,
      workshopValidationRuns.snapshotId,
    ),
  ).where(and(
    eq(workshopValidationRuns.validationRunId, claim.work.validationRunId),
    eq(workshopValidationRuns.status, 'queued'),
    sql`${workshopValidationRuns.workflowRunId}
      is not distinct from ${claim.expectedWorkflowRunId}`,
    eq(workshopValidationRuns.dispatchLeaseToken, claim.leaseToken),
    sql`${workshopValidationRuns.dispatchLeaseExpiresAt}
      > statement_timestamp()`,
  ));
  if (!identity) return false;

  let reportEnvelope: ReturnType<typeof validationExecutionReportCodec.encode>;
  try {
    const canonicalSnapshot = requireCanonicalJson(identity.contentEnvelope);
    if (
      createHash('sha256').update(canonicalSnapshot, 'utf8').digest('hex')
        !== identity.snapshotHash
      || Buffer.byteLength(canonicalSnapshot, 'utf8') !== identity.payloadBytes
    ) return false;
    const snapshot = validationSnapshotCodec.decode(identity.contentEnvelope).data;
    if (
      canonicalHash(snapshot.trustedCatalog) !== snapshot.catalogHash
      || snapshot.packageRecordId !== identity.packageRecordId
      || snapshot.workItemId !== identity.workItemId
      || snapshot.draftId !== identity.draftId
      || snapshot.revision !== identity.revision
      || snapshot.sourceDraftHash !== identity.sourceDraftHash
    ) return false;
    reportEnvelope = validationExecutionReportCodec.encode(
      validationExecutionReportDataSchemaV1.parse({
        validationRunId: claim.work.validationRunId,
        snapshotId: identity.snapshotId,
        draftId: snapshot.draftId,
        revision: snapshot.revision,
        sourceDraftHash: snapshot.sourceDraftHash,
        snapshotHash: identity.snapshotHash,
        catalogHash: snapshot.catalogHash,
        rulesetVersion: identity.rulesetVersion,
        status: 'failed',
        failure: {
          code: 'workflow_start_failed',
          message: failure.retryable
            ? 'Validation Workflow could not start'
            : 'Validation Workflow configuration is invalid',
          retryable: failure.retryable,
        },
      }),
    );
  } catch {
    return false;
  }
  const [updated] = await transaction.update(workshopValidationRuns).set({
    status: 'failed',
    workflowRunId: null,
    dispatchAcknowledgedAt: null,
    dispatchLeaseToken: null,
    dispatchLeaseExpiresAt: null,
    dispatchUpdatedAt: sql`statement_timestamp()`,
    reportEnvelope,
    reportHash: canonicalHash(reportEnvelope),
    completedAt: sql`statement_timestamp()`,
    updatedAt: sql`statement_timestamp()`,
  }).where(and(
    eq(workshopValidationRuns.validationRunId, claim.work.validationRunId),
    eq(workshopValidationRuns.status, 'queued'),
    sql`${workshopValidationRuns.workflowRunId}
      is not distinct from ${claim.expectedWorkflowRunId}`,
    eq(workshopValidationRuns.dispatchLeaseToken, claim.leaseToken),
    sql`${workshopValidationRuns.dispatchLeaseExpiresAt}
      > statement_timestamp()`,
  )).returning({ validationRunId: workshopValidationRuns.validationRunId });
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
    publicationFailureDataSchemaV1.parse(
      failure.code === 'development_publication_unsupported'
        ? {
            code: 'PUBLICATION_DEVELOPMENT_WORKFLOW_UNSUPPORTED',
            classification: 'workflow_start',
            retryable: true,
            safeMessage:
              'Start publication from the deployed Preview Workshop; Development does not run publication Workflows',
          }
        : {
            code: 'PUBLICATION_WORKFLOW_START_FAILED',
            classification: 'workflow_start',
            retryable: failure.retryable,
            safeMessage: failure.retryable
              ? 'Publication Workflow could not start'
              : 'Publication Workflow configuration is invalid',
          },
    ),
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

export function createDrizzleWorkshopWorkflowDispatchPersistence():
WorkshopWorkflowDispatchPersistence<WorkshopDatabaseTransaction> {
  return Object.freeze({
    claimValidation,
    claimPublication,
    acknowledge,
    failValidation,
    failPublication,
  });
}
