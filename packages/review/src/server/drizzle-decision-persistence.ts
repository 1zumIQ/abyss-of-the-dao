import { safeCanonicalJsonEquals } from '@daoyuan/schema/canonical-json';
import 'server-only';

import { runPromise } from '@daoyuan/effect-kit/run';
import {
  hasWorkshopReviewCapability,
  workshopActorSchema,
  type WorkshopActor,
  type WorkshopProfileStatus,
  type WorkshopRole,
} from '@daoyuan/workshop-governance/identity/domain';
import type { WorkshopPackageType } from '@daoyuan/content/workshop-identity';
import { compareBinaryText } from '@daoyuan/domain/resolution/graph';
import { publicationBuildPlanCodec } from '@daoyuan/publication/domain/build-plan';
import {
  materializeApprovalCatalog,
  storeApprovalCardManifests,
} from '@daoyuan/publication/server/approval-catalog';
import {
  reviewDecisionDetailsCodec,
  reviewFeedbackCodec,
  reviewSubmissionLineageSchemaV1,
  type ReviewDecisionReadModelV1,
} from '@daoyuan/review/domain';
import {
  loadWorkshopSubmissionLineage,
} from '@daoyuan/validation/server/drizzle-submission-lineage';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import {
  WORKSHOP_PROFILE_ROW_LOCK,
  workshopPackageAuditEvents,
  workshopPackageVersionWorkflows,
  workshopPackages,
  workshopPublicationAttempts,
  workshopPublisherProfiles,
  workshopReleasePublications,
  workshopReviewDecisions,
  workshopRoleGrants,
  workshopSubmissions,
} from '@daoyuan/database/workshop/schema';
import {
  and,
  asc,
  eq,
  inArray,
  isNull,
  sql,
} from 'drizzle-orm';
import * as Effect from 'effect/Effect';
import { awaitPort, promiseFunction } from '@daoyuan/effect-kit/ports';

import { hashPersistedReviewEnvelope } from './canonical';
import {
  projectPersistedReviewSubmission,
  readPersistedReviewDecision,
  reviewPersistenceFailure,
  reviewPersistenceSuccess,
  type ReviewSubmissionContextRows,
} from './drizzle-read-persistence';
import type {
  LockedReviewDecisionTarget,
  LockReviewDecisionRecord,
  PersistReviewDecisionRecord,
  ReviewPersistenceResult,
  WorkshopReviewDecisionPersistence,
} from './persistence';

function reviewerRoleFor(
  actor: WorkshopActor,
  packageType: WorkshopPackageType,
): WorkshopRole | null {
  if (!hasWorkshopReviewCapability(actor, packageType)) return null;
  return actor.roles.includes('admin') ? 'admin' : 'moderator';
}

type PackageOwnerHint = Readonly<{
  packageType: WorkshopPackageType;
  ownerProfileId: string | null;
  publisherId: string | null;
}>;

const lockCurrentDecisionActors = Effect.fn('review.lock-current-decision-actors')(function* (
  transaction: WorkshopDatabaseTransaction,
  expectedActor: WorkshopActor,
  packageHint: PackageOwnerHint,
): Effect.fn.Return<ReviewPersistenceResult<Readonly<{
  actor: WorkshopActor;
  effectiveRole: WorkshopRole;
  modOwnerProfileStatus: WorkshopProfileStatus | null;
  owner: ReviewSubmissionContextRows['owner'];
}>>, unknown> {
  if (
    packageHint.packageType === 'mod'
      ? packageHint.ownerProfileId === null || packageHint.publisherId === null
      : packageHint.ownerProfileId !== null || packageHint.publisherId !== null
  ) {
    return reviewPersistenceFailure('REVIEW_DATA_INTEGRITY_FAILED');
  }
  const profileIds = [...new Set([
    expectedActor.profileId,
    ...(packageHint.ownerProfileId === null ? [] : [packageHint.ownerProfileId]),
  ])].sort(compareBinaryText);
  const profiles = yield* awaitPort(transaction.select({
    profileId: workshopPublisherProfiles.profileId,
    publisherId: workshopPublisherProfiles.publisherId,
    status: workshopPublisherProfiles.status,
    displayName: workshopPublisherProfiles.lastKnownDisplayName,
    username: workshopPublisherProfiles.lastKnownUsername,
  }).from(workshopPublisherProfiles).where(inArray(
    workshopPublisherProfiles.profileId,
    profileIds,
  )).orderBy(asc(workshopPublisherProfiles.profileId)).for(WORKSHOP_PROFILE_ROW_LOCK));
  if (
    profiles.length !== profileIds.length
    || profiles.some((profile, index) => profile.profileId !== profileIds[index])
  ) {
    return reviewPersistenceFailure('REVIEW_DATA_INTEGRITY_FAILED');
  }
  const reviewerProfile = profiles.find(
    ({ profileId }) => profileId === expectedActor.profileId,
  );
  if (!reviewerProfile || reviewerProfile.publisherId !== expectedActor.publisherId) {
    return reviewPersistenceFailure('REVIEW_DATA_INTEGRITY_FAILED');
  }
  const modOwnerProfile = packageHint.ownerProfileId === null
    ? null
    : profiles.find(({ profileId }) => profileId === packageHint.ownerProfileId);
  if (
    packageHint.packageType === 'mod'
    && (
      !modOwnerProfile
      || modOwnerProfile.publisherId !== packageHint.publisherId
    )
  ) {
    return reviewPersistenceFailure('REVIEW_DATA_INTEGRITY_FAILED');
  }

  const grants = yield* awaitPort(transaction.select({
    role: workshopRoleGrants.role,
  }).from(workshopRoleGrants).where(and(
    eq(workshopRoleGrants.profileId, reviewerProfile.profileId),
    isNull(workshopRoleGrants.revokedAt),
  )).orderBy(asc(workshopRoleGrants.role)).for('update'));

  const parsed = workshopActorSchema.safeParse({
    profileId: reviewerProfile.profileId,
    publisherId: reviewerProfile.publisherId,
    status: reviewerProfile.status,
    roles: grants.map(({ role }) => role),
  });
  if (!parsed.success) return reviewPersistenceFailure('REVIEW_DATA_INTEGRITY_FAILED');
  const effectiveRole = reviewerRoleFor(parsed.data, packageHint.packageType);
  if (effectiveRole === null) return reviewPersistenceFailure('SUBMISSION_NOT_FOUND');
  return reviewPersistenceSuccess(Object.freeze({
    actor: parsed.data,
    effectiveRole,
    modOwnerProfileStatus: modOwnerProfile?.status ?? null,
    owner: modOwnerProfile
      ? {
        publisherId: modOwnerProfile.publisherId,
        displayName: modOwnerProfile.displayName,
        username: modOwnerProfile.username,
      }
      : null,
  }));
});

type LockedSubmissionContext = ReviewSubmissionContextRows & Readonly<{
  reviewerProfileId: string;
  reviewerEffectiveRole: WorkshopRole;
  modOwnerProfileStatus: WorkshopProfileStatus | null;
}>;

const lockSubmissionContext = Effect.fn('review.lock-submission-context')(function* (
  transaction: WorkshopDatabaseTransaction,
  actor: WorkshopActor,
  submissionId: string,
): Effect.fn.Return<ReviewPersistenceResult<LockedSubmissionContext>, unknown> {
  const [address] = yield* awaitPort(transaction.select({
    packageRecordId: workshopSubmissions.packageRecordId,
    workItemId: workshopSubmissions.workItemId,
  }).from(workshopSubmissions).where(eq(
    workshopSubmissions.submissionId,
    submissionId,
  )));
  if (!address) return reviewPersistenceFailure('SUBMISSION_NOT_FOUND');

  const [packageHint] = yield* awaitPort(transaction.select({
    packageType: workshopPackages.type,
    ownerProfileId: workshopPackages.ownerProfileId,
    publisherId: workshopPackages.publisherId,
  }).from(workshopPackages).where(eq(
    workshopPackages.packageRecordId,
    address.packageRecordId,
  )));
  if (!packageHint) return reviewPersistenceFailure('SUBMISSION_NOT_FOUND');

  const reviewer = yield* lockCurrentDecisionActors(
    transaction,
    actor,
    packageHint,
  );
  if (!reviewer.ok) return reviewer;

  const [packageRow] = yield* awaitPort(transaction.select({
    packageRecordId: workshopPackages.packageRecordId,
    packageId: workshopPackages.packageId,
    packageType: workshopPackages.type,
    ownerProfileId: workshopPackages.ownerProfileId,
    publisherId: workshopPackages.publisherId,
    deletedAt: workshopPackages.deletedAt,
  }).from(workshopPackages).where(eq(
    workshopPackages.packageRecordId,
    address.packageRecordId,
  )).for('update'));
  if (!packageRow || packageRow.deletedAt !== null || packageRow.packageId === null) {
    return reviewPersistenceFailure('SUBMISSION_NOT_FOUND');
  }
  if (
    packageRow.packageType !== packageHint.packageType
    || packageRow.ownerProfileId !== packageHint.ownerProfileId
    || packageRow.publisherId !== packageHint.publisherId
  ) {
    return reviewPersistenceFailure('REVIEW_DATA_INTEGRITY_FAILED');
  }
  const effectiveRole = reviewerRoleFor(
    reviewer.value.actor,
    packageRow.packageType,
  );
  if (effectiveRole === null) return reviewPersistenceFailure('SUBMISSION_NOT_FOUND');

  const [workflow] = yield* awaitPort(transaction.select({
    status: workshopPackageVersionWorkflows.status,
    baseReleaseId: workshopPackageVersionWorkflows.baseReleaseId,
  }).from(workshopPackageVersionWorkflows).where(and(
    eq(workshopPackageVersionWorkflows.workItemId, address.workItemId),
    eq(
      workshopPackageVersionWorkflows.packageRecordId,
      packageRow.packageRecordId,
    ),
  )).for('update'));
  if (!workflow) return reviewPersistenceFailure('SUBMISSION_NOT_FOUND');

  const submission = yield* loadWorkshopSubmissionLineage(
    transaction,
    submissionId,
    true,
  );
  if (!submission || submission.packageId !== packageRow.packageId) {
    return reviewPersistenceFailure('REVIEW_DATA_INTEGRITY_FAILED');
  }

  return reviewPersistenceSuccess(Object.freeze({
    submission,
    submittedAt: submission.submittedAt.toISOString(),
    packageType: packageRow.packageType,
    ownerProfileId: packageRow.ownerProfileId,
    owner: reviewer.value.owner,
    packageDeletedAt: packageRow.deletedAt,
    workflowStatus: workflow.status,
    baseReleaseId: workflow.baseReleaseId,
    reviewerProfileId: reviewer.value.actor.profileId,
    reviewerEffectiveRole: effectiveRole,
    modOwnerProfileStatus: reviewer.value.modOwnerProfileStatus,
  }));
});

/**
 * The plan's approval catalog materializes from exactly the CardManifests the
 * decision stores, so a later reader in any isolate finds every row it names.
 */
function approvalCatalogIsStored(
  publication: NonNullable<PersistReviewDecisionRecord['publication']>,
): boolean {
  const reference = publication.buildPlan.approvalCatalogReference;
  if (reference === undefined) return false;
  materializeApprovalCatalog(
    reference,
    publication.buildPlan.approvalCatalogHash,
    publication.approvalCardManifests,
  );
  return publication.approvalCardManifests.length === reference.cardManifestHashes.length;
}

const persistDecision = Effect.fn('review.persist-decision')(function* (
  transaction: WorkshopDatabaseTransaction,
  record: PersistReviewDecisionRecord,
): Effect.fn.Return<ReviewPersistenceResult<ReviewDecisionReadModelV1>, unknown> {
  const lineage = record.target.queueItem;
  if (
    record.target.decision !== null
    || record.target.workflowStatus !== 'awaiting_review'
    || (
      (record.target.queueItem.packageType === 'mod')
      !== (record.target.modOwnerProfileStatus !== null)
    )
    || ((record.details.outcome === 'approved') !== (record.publication !== null))
    || (record.details.outcome === 'approved' && record.feedback.length !== 0)
    || (
      record.details.outcome === 'rejected'
      && !safeCanonicalJsonEquals(
        record.details.feedback,
        record.feedback.map(({ value }) => value),
      )
    )
  ) {
    return reviewPersistenceFailure('REVIEW_DATA_INTEGRITY_FAILED');
  }
  if (
    record.details.outcome === 'approved'
    && record.target.queueItem.packageType === 'mod'
    && record.target.modOwnerProfileStatus !== 'active'
  ) {
    return reviewPersistenceFailure('REVIEW_OWNER_INELIGIBLE');
  }
  try {
    if (
      record.detailsHash !== hashPersistedReviewEnvelope(record.detailsEnvelope)
      || !safeCanonicalJsonEquals(
        reviewDecisionDetailsCodec.decode(record.detailsEnvelope).data,
        record.details,
      )
      || record.feedback.some((feedback) => (
        feedback.hash !== hashPersistedReviewEnvelope(feedback.envelope)
        || !safeCanonicalJsonEquals(
          reviewFeedbackCodec.decode(feedback.envelope).data,
          feedback.value,
        )
      ))
      || (record.publication !== null && (
        record.publication.buildPlanHash
          !== hashPersistedReviewEnvelope(record.publication.buildPlanEnvelope)
        || !safeCanonicalJsonEquals(
          publicationBuildPlanCodec.decode(
            record.publication.buildPlanEnvelope,
          ).data,
          record.publication.buildPlan,
        )
        || record.publication.buildPlan.sourceLineage.releasePublicationId
          !== record.publication.releasePublicationId
        || record.publication.buildPlan.sourceLineage.approvalDecisionId
          !== record.decisionId
        || record.publication.buildPlan.sourceLineage.baseReleaseId
          !== record.target.baseReleaseId
        || !approvalCatalogIsStored(record.publication)
        || !safeCanonicalJsonEquals({
          submissionId: record.publication.buildPlan.sourceLineage.submissionId,
          packageRecordId: record.publication.buildPlan.sourceLineage.packageRecordId,
          workItemId: record.publication.buildPlan.sourceLineage.workItemId,
          snapshotId: record.publication.buildPlan.sourceLineage.snapshotId,
          snapshotHash: record.publication.buildPlan.sourceLineage.snapshotHash,
          validationRunId: record.publication.buildPlan.sourceLineage.validationRunId,
          rulesetVersion: record.publication.buildPlan.sourceLineage.rulesetVersion,
          reportHash: record.publication.buildPlan.sourceLineage.reportHash,
          contentHash: record.publication.buildPlan.sourceLineage.contentHash,
          packageId: record.publication.buildPlan.sourceLineage.packageId,
          version: record.publication.buildPlan.sourceLineage.version,
        }, {
          submissionId: lineage.submissionId,
          packageRecordId: lineage.packageRecordId,
          workItemId: lineage.workItemId,
          snapshotId: lineage.snapshotId,
          snapshotHash: lineage.snapshotHash,
          validationRunId: lineage.validationRunId,
          rulesetVersion: lineage.rulesetVersion,
          reportHash: lineage.reportHash,
          contentHash: lineage.contentHash,
          packageId: lineage.packageId,
          version: lineage.version,
        })
      ))
    ) {
      return reviewPersistenceFailure('REVIEW_DATA_INTEGRITY_FAILED');
    }
  } catch (cause) {
    return reviewPersistenceFailure('REVIEW_DATA_INTEGRITY_FAILED', cause);
  }

  yield* awaitPort(transaction.insert(workshopPackageAuditEvents).values({
    eventId: record.auditEventId,
    packageRecordId: lineage.packageRecordId,
    eventType: record.details.outcome === 'approved'
      ? 'submission_review_approved'
      : 'submission_review_rejected',
    actorProfileId: record.target.reviewerProfileId,
    detailsEnvelope: {
      schemaVersion: 1,
      data: { decisionId: record.decisionId },
    },
    occurredAt: sql`statement_timestamp()`,
  }));

  yield* awaitPort(transaction.insert(workshopReviewDecisions).values({
    decisionId: record.decisionId,
    submissionId: lineage.submissionId,
    packageRecordId: lineage.packageRecordId,
    outcome: record.details.outcome,
    reviewerProfileId: record.target.reviewerProfileId,
    reviewerEffectiveRole: record.target.reviewerEffectiveRole,
    detailsEnvelope: record.detailsEnvelope,
    detailsHash: record.detailsHash,
    auditEventId: record.auditEventId,
    decidedAt: sql`statement_timestamp()`,
  }));

  if (record.details.outcome === 'approved') {
    const publication = record.publication;
    if (publication === null) {
      return reviewPersistenceFailure('REVIEW_DATA_INTEGRITY_FAILED');
    }
    yield* storeApprovalCardManifests(transaction, publication.approvalCardManifests);
    yield* awaitPort(transaction.insert(workshopReleasePublications).values({
      releasePublicationId: publication.releasePublicationId,
      approvalDecisionId: record.decisionId,
      decisionOutcome: 'approved',
      submissionId: lineage.submissionId,
      packageRecordId: lineage.packageRecordId,
      version: lineage.version,
      plannedReleaseId: publication.buildPlan.plannedReleaseId,
      status: 'pending',
      inputEnvelope: publication.buildPlanEnvelope,
      inputHash: publication.buildPlanHash,
      createdAt: sql`statement_timestamp()`,
      updatedAt: sql`statement_timestamp()`,
    }));
    yield* awaitPort(transaction.insert(workshopPublicationAttempts).values({
      attemptId: publication.initialAttemptId,
      releasePublicationId: publication.releasePublicationId,
      reason: 'initial',
      initiatedByProfileId: record.target.reviewerProfileId,
      status: 'pending',
      createdAt: sql`statement_timestamp()`,
      updatedAt: sql`statement_timestamp()`,
    }));
  }

  const [transitioned] = yield* awaitPort(transaction.update(
    workshopPackageVersionWorkflows,
  ).set(record.details.outcome === 'approved' ? {
    status: 'approved',
    updatedAt: sql`statement_timestamp()`,
  } : {
    status: 'rejected',
    completedAt: sql`statement_timestamp()`,
    updatedAt: sql`statement_timestamp()`,
  }).where(and(
    eq(workshopPackageVersionWorkflows.workItemId, lineage.workItemId),
    eq(workshopPackageVersionWorkflows.packageRecordId, lineage.packageRecordId),
    eq(workshopPackageVersionWorkflows.status, 'awaiting_review'),
  )).returning({ workItemId: workshopPackageVersionWorkflows.workItemId }));
  if (!transitioned) return reviewPersistenceFailure('SUBMISSION_NOT_REVIEWABLE');
  const persisted = yield* readPersistedReviewDecision(
    transaction,
    reviewSubmissionLineageSchemaV1.parse({
      submissionId: lineage.submissionId,
      packageRecordId: lineage.packageRecordId,
      workItemId: lineage.workItemId,
      snapshotId: lineage.snapshotId,
      snapshotHash: lineage.snapshotHash,
      validationRunId: lineage.validationRunId,
      rulesetVersion: lineage.rulesetVersion,
      reportHash: lineage.reportHash,
      contentHash: lineage.contentHash,
      packageId: lineage.packageId,
      version: lineage.version,
    }),
  );
  if (!persisted.ok) return persisted;
  return persisted.value === null
    ? reviewPersistenceFailure('REVIEW_DATA_INTEGRITY_FAILED')
    : reviewPersistenceSuccess(persisted.value);
});

export function createDrizzleWorkshopReviewDecisionPersistence():
WorkshopReviewDecisionPersistence<WorkshopDatabaseTransaction> {
  return Object.freeze({
    lockDecisionTarget(
      transaction: WorkshopDatabaseTransaction,
      record: LockReviewDecisionRecord,
    ) {
      return runPromise(Effect.gen(function* () {
        const locked = yield* lockSubmissionContext(
          transaction,
          record.actor,
          record.submissionId,
        );
        if (!locked.ok) return locked;
        if (locked.value.submission.snapshotHash !== record.expectedSnapshotHash) {
          return reviewPersistenceFailure('SUBMISSION_SNAPSHOT_CONFLICT');
        }
        const projected = yield* projectPersistedReviewSubmission(
          transaction,
          locked.value,
        );
        if (!projected.ok) return projected;
        const submission = projected.value;
        if (
          submission.decision === null
          && submission.workflowStatus !== 'awaiting_review'
        ) {
          return reviewPersistenceFailure('SUBMISSION_NOT_REVIEWABLE');
        }
        const target: LockedReviewDecisionTarget = Object.freeze({
          ...submission,
          reviewerProfileId: locked.value.reviewerProfileId,
          reviewerEffectiveRole: locked.value.reviewerEffectiveRole,
          modOwnerProfileStatus: locked.value.modOwnerProfileStatus,
        });
        return reviewPersistenceSuccess(target);
      }));
    },
    persistDecision: promiseFunction(persistDecision),
  });
}
