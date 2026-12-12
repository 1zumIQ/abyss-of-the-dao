import 'server-only';

import { workshopReviewDecisions } from '@daoyuan/database/workshop/schema';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';

/**
 * Review decisions, joined to a submission by `submissionId`, for reads that
 * show a decision beside their own rows. `name` keeps two joins in one query
 * apart. Read-only: dashboard and editor reads load this entry.
 */
export function reviewDecisionEvidenceSubquery<Name extends string>(
  transaction: WorkshopDatabaseTransaction,
  name: Name,
) {
  return transaction.select({
    submissionId: workshopReviewDecisions.submissionId,
    decisionId: workshopReviewDecisions.decisionId,
    outcome: workshopReviewDecisions.outcome,
    detailsEnvelope: workshopReviewDecisions.detailsEnvelope,
    detailsHash: workshopReviewDecisions.detailsHash,
    decidedAt: workshopReviewDecisions.decidedAt,
  }).from(workshopReviewDecisions).as(name);
}
