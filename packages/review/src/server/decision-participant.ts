import 'server-only';

/** The facts of a just-persisted decision that an advisory capability records in the same transaction. */
export type ReviewDecisionAnalysisSubject = Readonly<{
  decisionId: string;
  submissionId: string;
  packageRecordId: string;
  snapshotHash: string;
  /** Whether the decided snapshot's verified frozen content has a script entry. */
  containsScript: boolean;
  /** Opaque token of the advisory analysis view the reviewer saw; Review never interprets it. */
  viewToken: string | null;
}>;

/**
 * Joins a fresh decision's transaction. `rejected` means the decision named
 * an analysis view the participant could not match, so nothing commits.
 */
export type ReviewDecisionAnalysisParticipant<Transaction> = (
  transaction: Transaction,
  subject: ReviewDecisionAnalysisSubject,
) => Promise<'accepted' | 'rejected'>;

/** The decision named an analysis view the participant could not match; the transaction rolls back. */
export class ReviewDecisionAnalysisRejectedError extends Error {
  constructor(options?: ErrorOptions) {
    super('The review decision named an analysis view that could not be matched', options);
    this.name = 'ReviewDecisionAnalysisRejectedError';
  }
}
