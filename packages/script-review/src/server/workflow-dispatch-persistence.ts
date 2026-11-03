import 'server-only';

import { and, eq, isNull, lte, or, sql } from 'drizzle-orm';
import { v7 as uuidV7 } from 'uuid';

import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import {
  WORKSHOP_WORKFLOW_DISPATCH_LEASE_SECONDS,
  workshopScriptReviewAttempts as attempts,
} from '@daoyuan/database/workshop/schema';
import { canonicalJsonSha256 } from '@daoyuan/schema/canonical-json-identity';
import { scriptReviewFailureCodec } from '@daoyuan/script-review/domain/attempt';
import type {
  WorkshopWorkflowDispatchAcknowledgement,
  WorkshopWorkflowDispatchClaim,
  WorkshopWorkflowDispatchFailure,
  WorkshopWorkflowDispatchScriptReviewPersistence,
} from '@daoyuan/workflow-dispatch/server';

const dispatchLeaseInterval = sql.raw(
  `interval '${WORKSHOP_WORKFLOW_DISPATCH_LEASE_SECONDS} seconds'`,
);

/** Only a pending attempt that has not acknowledged a Workflow run is dispatchable. */
function undispatched(attemptId: string) {
  return and(
    eq(attempts.attemptId, attemptId),
    eq(attempts.status, 'pending'),
    isNull(attempts.workflowRunId),
  );
}

async function claimScriptReview(
  transaction: WorkshopDatabaseTransaction,
  attemptId: string,
): Promise<WorkshopWorkflowDispatchClaim | null> {
  const leaseToken = uuidV7();
  const [claimed] = await transaction.update(attempts).set({
    dispatchAttemptCount: sql`${attempts.dispatchAttemptCount} + 1`,
    dispatchLeaseToken: leaseToken,
    dispatchLeaseExpiresAt: sql`statement_timestamp() + ${dispatchLeaseInterval}`,
  }).where(and(
    undispatched(attemptId),
    or(
      isNull(attempts.dispatchLeaseExpiresAt),
      lte(attempts.dispatchLeaseExpiresAt, sql`statement_timestamp()`),
    ),
  )).returning({
    submissionId: attempts.submissionId,
    dispatchAttemptCount: attempts.dispatchAttemptCount,
  });
  if (!claimed) return null;
  return Object.freeze({
    work: Object.freeze({
      kind: 'script_review' as const,
      submissionId: claimed.submissionId,
      attemptId,
    }),
    leaseToken,
    dispatchAttemptCount: claimed.dispatchAttemptCount,
    expectedWorkflowRunId: null,
    deadlineAt: null,
  });
}

async function acknowledgeScriptReview(
  transaction: WorkshopDatabaseTransaction,
  claim: WorkshopWorkflowDispatchClaim,
  workflowRunId: string,
): Promise<WorkshopWorkflowDispatchAcknowledgement> {
  if (claim.work.kind !== 'script_review') return Object.freeze({ status: 'lost' });
  const [acknowledged] = await transaction.update(attempts).set({
    workflowRunId,
    dispatchLeaseToken: null,
    dispatchLeaseExpiresAt: null,
  }).where(and(
    undispatched(claim.work.attemptId),
    eq(attempts.dispatchLeaseToken, claim.leaseToken),
    sql`${attempts.dispatchLeaseExpiresAt} > statement_timestamp()`,
  )).returning({ attemptId: attempts.attemptId });
  return Object.freeze({ status: acknowledged ? 'acknowledged' : 'lost' });
}

/** Settles an attempt whose Workflow could not start; retries are new attempts. */
async function failScriptReview(
  transaction: WorkshopDatabaseTransaction,
  claim: WorkshopWorkflowDispatchClaim,
  failure: WorkshopWorkflowDispatchFailure,
): Promise<boolean> {
  if (claim.work.kind !== 'script_review') return false;
  const failureEnvelope = scriptReviewFailureCodec.encode({
    code: 'SCRIPT_REVIEW_DISPATCH_FAILED',
    stage: 'dispatch',
    retryable: failure.retryable,
    safeMessage: failure.retryable
      ? 'Script Review analysis could not start'
      : 'Script Review analysis configuration is invalid',
  });
  const [failed] = await transaction.update(attempts).set({
    status: 'failed',
    failureEnvelope,
    failureHash: canonicalJsonSha256(failureEnvelope),
  }).where(and(
    undispatched(claim.work.attemptId),
    eq(attempts.dispatchLeaseToken, claim.leaseToken),
  )).returning({ attemptId: attempts.attemptId });
  return failed !== undefined;
}

/** Workflow dispatch leases, acknowledgements and start failures of Script Review attempts. */
export function createDrizzleScriptReviewWorkflowDispatchPersistence():
WorkshopWorkflowDispatchScriptReviewPersistence<WorkshopDatabaseTransaction> {
  return Object.freeze({
    claimScriptReview,
    acknowledgeScriptReview,
    failScriptReview,
  });
}
