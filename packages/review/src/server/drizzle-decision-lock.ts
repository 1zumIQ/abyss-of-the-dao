import 'server-only';

import { workshopReviewDecisions } from '@daoyuan/database/workshop/schema';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import { and, eq } from 'drizzle-orm';
import * as Effect from 'effect/Effect';
import { awaitPort } from '@daoyuan/effect-kit/ports';

/**
 * Locks the decision on a package's submission in the caller's transaction,
 * after the caller has locked the package and the submission.
 */
export const lockSubmissionReviewDecision = Effect.fn('review.lock-submission-review-decision')(function* (
  transaction: WorkshopDatabaseTransaction,
  submission: Readonly<{ submissionId: string; packageRecordId: string }>,
) {
  const [decision] = yield* awaitPort(transaction.select({
    decisionId: workshopReviewDecisions.decisionId,
    submissionId: workshopReviewDecisions.submissionId,
    packageRecordId: workshopReviewDecisions.packageRecordId,
    outcome: workshopReviewDecisions.outcome,
  }).from(workshopReviewDecisions).where(and(
    eq(workshopReviewDecisions.submissionId, submission.submissionId),
    eq(workshopReviewDecisions.packageRecordId, submission.packageRecordId),
  )).for('update'));
  return decision;
});
