import 'server-only';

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
} from '@daoyuan/publication/domain';
import { canonicalJsonSha256 } from '@daoyuan/schema/canonical-json-identity';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import {
  WORKSHOP_WORKFLOW_DISPATCH_LEASE_SECONDS,
  workshopPublicationAttempts,
  workshopReleasePublications,
} from '@daoyuan/database/workshop/schema';
import {
  encodeWorkshopWorkflowDispatchFailure,
  type WorkshopWorkflowDispatchAcknowledgement,
  type WorkshopWorkflowDispatchClaim,
  type WorkshopWorkflowDispatchFailure,
  type WorkshopWorkflowDispatchPublicationPersistence,
} from '@daoyuan/workflow-dispatch/server';

const dispatchLeaseInterval = sql.raw(
  `interval '${WORKSHOP_WORKFLOW_DISPATCH_LEASE_SECONDS} seconds'`,
);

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
  )).returning({
    attemptId: workshopPublicationAttempts.attemptId,
    dispatchAttemptCount: workshopPublicationAttempts.dispatchAttemptCount,
  });
  if (!claimed) return null;
  return Object.freeze({
    work: Object.freeze({
      kind: 'publication' as const,
      releasePublicationId,
      attemptId: claimed.attemptId,
    }),
    leaseToken,
    dispatchAttemptCount: claimed.dispatchAttemptCount,
    expectedWorkflowRunId: null,
    deadlineAt: null,
  });
}

async function acknowledgePublication(
  transaction: WorkshopDatabaseTransaction,
  claim: WorkshopWorkflowDispatchClaim,
  workflowRunId: string,
): Promise<WorkshopWorkflowDispatchAcknowledgement> {
  if (claim.work.kind !== 'publication') return Object.freeze({ status: 'lost' });
  // Match execution's publication -> attempt lock order before the attempt's
  // guard trigger reads its publication, including when the Workflow starts first.
  await transaction.select({
    releasePublicationId: workshopReleasePublications.releasePublicationId,
  }).from(workshopReleasePublications).where(eq(
    workshopReleasePublications.releasePublicationId,
    claim.work.releasePublicationId,
  )).for('update');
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

async function failPublication(
  transaction: WorkshopDatabaseTransaction,
  claim: WorkshopWorkflowDispatchClaim,
  failure: WorkshopWorkflowDispatchFailure,
): Promise<boolean> {
  if (claim.work.kind !== 'publication') return false;
  const dispatchFailure = encodeWorkshopWorkflowDispatchFailure(failure);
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
    failureHash: canonicalJsonSha256(executionFailure),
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

/** Workflow dispatch leases, acknowledgements and start failures of publication attempts. */
export function createDrizzlePublicationWorkflowDispatchPersistence():
WorkshopWorkflowDispatchPublicationPersistence<WorkshopDatabaseTransaction> {
  return Object.freeze({
    claimPublication,
    acknowledgePublication,
    failPublication,
  });
}
