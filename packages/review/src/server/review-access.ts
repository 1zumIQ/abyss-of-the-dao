import 'server-only';

import type { WorkshopActor } from '@daoyuan/workshop-governance/identity/domain';
import { WORKSHOP_PACKAGE_TYPES, type WorkshopPackageType } from '@daoyuan/content/workshop-identity';
import {
  requirePublicationRetryCapability,
  reviewSubmissionIdSchema,
  submissionRejectionReadModelSchemaV1,
  WorkshopReviewError,
  type SubmissionRejectionReadModelV1,
  type WorkshopReviewErrorCode,
} from '@daoyuan/review/domain';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort } from '@daoyuan/effect-kit/ports';

import type {
  ReviewPersistenceResult,
  ReviewSubmissionAccessRead,
  ReviewSubmissionRead,
  WorkshopReviewReadPersistence,
} from './persistence';

const failureMessages: Readonly<Record<WorkshopReviewErrorCode, string>> = {
  SUBMISSION_NOT_FOUND: 'The requested Workshop submission does not exist',
  SUBMISSION_NOT_REVIEWABLE: 'The Workshop submission is not awaiting review',
  SUBMISSION_ALREADY_DECIDED: 'The Workshop submission already has a different decision',
  SUBMISSION_SNAPSHOT_CONFLICT: 'The Workshop submission snapshot is stale',
  REVIEW_FORBIDDEN: 'The Workshop reviewer does not have the required permission',
  REVIEW_OWNER_INELIGIBLE: 'The Workshop MOD owner is not currently eligible to publish',
  REVIEW_DEPENDENCY_INVALID: 'The Workshop submission is no longer publishable',
  REVIEW_FEEDBACK_LOCATOR_INVALID: 'The Workshop review feedback locator is invalid',
  REVIEW_REVISION_CONFLICT: 'The rejected Workshop revision conflicts with current state',
  REVIEW_DATA_INTEGRITY_FAILED: 'Persisted Workshop review data is inconsistent',
  REVIEW_INFRASTRUCTURE_FAILED: 'Workshop review could not complete',
};

export function reviewFailure(
  code: WorkshopReviewErrorCode,
  message = failureMessages[code],
  options?: ErrorOptions,
): WorkshopReviewError {
  return new WorkshopReviewError(code, message, options);
}

export function unwrapReviewPersistence<Value>(
  result: ReviewPersistenceResult<Value>,
): Value {
  if (result.ok) return result.value;
  throw reviewFailure(result.code, undefined, { cause: result.cause });
}

function canReviewPackageType(
  actor: WorkshopActor,
  packageType: WorkshopPackageType,
): boolean {
  try {
    requirePublicationRetryCapability(actor, packageType);
    return true;
  } catch {
    return false;
  }
}

export function allowedReviewPackageTypes(
  actor: WorkshopActor,
): readonly WorkshopPackageType[] {
  return WORKSHOP_PACKAGE_TYPES.filter((packageType) => (
    canReviewPackageType(actor, packageType)
  ));
}

function canReviewSubmission(
  actor: WorkshopActor,
  submission: ReviewSubmissionAccessRead,
): boolean {
  return canReviewPackageType(actor, submission.queueItem.packageType);
}

export function requireVisibleReviewAccess(
  actor: WorkshopActor,
  submission: ReviewSubmissionAccessRead,
): void {
  if (!canReviewSubmission(actor, submission)) {
    throw reviewFailure('SUBMISSION_NOT_FOUND');
  }
}

export const readReviewSubmission = Effect.fn('review.read-review-submission')(function* <Transaction>(
  persistence: Pick<WorkshopReviewReadPersistence<Transaction>, 'readSubmission'>,
  transaction: Transaction,
  rawSubmissionId: unknown,
): Effect.fn.Return<ReviewSubmissionRead, unknown> {
  const submissionId = reviewSubmissionIdSchema.parse(rawSubmissionId);
  return unwrapReviewPersistence(
    (yield* awaitPort(persistence.readSubmission(transaction, submissionId))),
  );
});

/** Finds a live submission's visibility facts without reading its content. */
export function readReviewSubmissionAccess<Transaction>(
  persistence: Pick<WorkshopReviewReadPersistence<Transaction>, 'readSubmissionAccess'>,
  transaction: Transaction,
  rawSubmissionId: unknown,
): Promise<ReviewSubmissionAccessRead> {
  return runPromise(Effect.gen(function* () {
    const submissionId = reviewSubmissionIdSchema.parse(rawSubmissionId);
    return unwrapReviewPersistence(
      (yield* awaitPort(persistence.readSubmissionAccess(transaction, submissionId))),
    );
  }));
}

/** The MOD's owner and the actors who review the package type see its diff and rejection. */
export function canReadSubmissionDiff(
  actor: WorkshopActor,
  submission: ReviewSubmissionAccessRead,
): boolean {
  if (actor.status !== 'active') return false;
  return submission.queueItem.packageType === 'mod'
    && submission.queueItem.ownerProfileId === actor.profileId
    || canReviewSubmission(actor, submission);
}

/**
 * A rejection is its decision bound to the submission's lineage: the author and reviewers read it
 * without the submission's content, validation report or snapshot, which it does not show.
 */
export const readReviewSubmissionRejection = Effect.fn('review.read-review-submission-rejection')(function* <Transaction>(
  persistence: Pick<WorkshopReviewReadPersistence<Transaction>, 'readSubmissionAccess' | 'readSubmissionDecision'>,
  actor: WorkshopActor,
  transaction: Transaction,
  rawSubmissionId: unknown,
): Effect.fn.Return<SubmissionRejectionReadModelV1, unknown> {
  const access = yield* awaitPort(readReviewSubmissionAccess(
    persistence,
    transaction,
    rawSubmissionId,
  ));
  if (!canReadSubmissionDiff(actor, access)) {
    throw reviewFailure('SUBMISSION_NOT_FOUND');
  }
  const decision = unwrapReviewPersistence(
    (yield* awaitPort(persistence.readSubmissionDecision(transaction, access))),
  );
  if (decision?.outcome !== 'rejected') {
    throw reviewFailure('SUBMISSION_NOT_REVIEWABLE');
  }
  return submissionRejectionReadModelSchemaV1.parse({
    decisionId: decision.decisionId,
    submissionId: decision.submissionId,
    packageRecordId: decision.packageRecordId,
    workItemId: decision.workItemId,
    snapshotId: decision.snapshotId,
    snapshotHash: decision.snapshotHash,
    validationRunId: decision.validationRunId,
    rulesetVersion: decision.rulesetVersion,
    reportHash: decision.reportHash,
    contentHash: decision.contentHash,
    packageId: decision.packageId,
    version: decision.version,
    reason: decision.reason,
    feedback: decision.feedback,
    decidedAt: decision.decidedAt,
  });
});
