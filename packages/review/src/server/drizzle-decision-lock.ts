import 'server-only';

import { workshopReviewDecisions } from '@daoyuan/database/workshop/schema';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import { and, eq } from 'drizzle-orm';

/**
 * Locks the decision on a package's submission in the caller's transaction,
 * after the caller has locked the package and the submission.
 */
export async function lockSubmissionReviewDecision(
  transaction: WorkshopDatabaseTransaction,
  submission: Readonly<{ submissionId: string; packageRecordId: string }>,
) {
  const [decision] = await transaction.select({
    decisionId: workshopReviewDecisions.decisionId,
    submissionId: workshopReviewDecisions.submissionId,
    packageRecordId: workshopReviewDecisions.packageRecordId,
    outcome: workshopReviewDecisions.outcome,
  }).from(workshopReviewDecisions).where(and(
    eq(workshopReviewDecisions.submissionId, submission.submissionId),
    eq(workshopReviewDecisions.packageRecordId, submission.packageRecordId),
  )).for('update');
  return decision;
}
