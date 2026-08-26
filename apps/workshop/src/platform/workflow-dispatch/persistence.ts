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
import type { WorkshopDatabaseTransaction } from '@/platform/database/contract';
import {
  workshopPublicationAttempts,
  workshopValidationRuns,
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
  recordFailure(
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
    isNull(workshopValidationRuns.workflowRunId),
    lte(workshopValidationRuns.nextDispatchAt, sql`statement_timestamp()`),
    or(
      isNull(workshopValidationRuns.dispatchLeaseExpiresAt),
      lte(
        workshopValidationRuns.dispatchLeaseExpiresAt,
        sql`statement_timestamp()`,
      ),
    ),
  )).returning({
    deadlineAt: workshopValidationRuns.deadlineAt,
  });
  if (!claimed) return null;
  return Object.freeze({
    work: Object.freeze({
      kind: 'validation' as const,
      validationRunId,
    }),
    leaseToken,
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

async function recordFailure(
  transaction: WorkshopDatabaseTransaction,
  claim: WorkshopWorkflowDispatchClaim,
  failure: WorkshopWorkflowDispatchFailure,
): Promise<boolean> {
  const encoded = encodedDispatchFailure(failure);
  if (claim.work.kind === 'validation') {
    const [updated] = await transaction.update(workshopValidationRuns).set({
      nextDispatchAt: sql`statement_timestamp()`,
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
    nextDispatchAt: sql`statement_timestamp()`,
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
    recordFailure,
    failPublication,
  });
}
