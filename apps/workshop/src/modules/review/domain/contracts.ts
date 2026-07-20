import {
  createEnvelopeSchema,
  createVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

import {
  assetIdSchema,
  dlcPackageSchemaV1,
  labelSchema,
  modPackageSchemaV1,
  normalizedTextSchema,
  packageVersionSchema,
  reviewFeedbackSchemaV1,
  sha256Schema,
  validationLocatorSchemaV1,
} from '@/modules/content/domain';
import { workshopRoleSchema } from '@/modules/identity/domain';
import { prePublicationCandidateResolutionSchemaV1 } from '@/modules/resolution/domain';
import {
  passingValidationExecutionReportSchemaV1,
  submissionContentEnvelopeSchemaV1,
  ValidationExecutionReportSchemaVersion,
  validationRulesetVersionSchema,
} from '@/modules/validation/domain';

import { reviewDiffDataSchemaV1 } from './diff';

export const WorkshopReviewProtocolSchemaVersion = 1 as const;
export const ReviewDecisionSchemaVersion = 1 as const;
export const ReviewFeedbackSchemaVersion = 1 as const;
export const ReleasePublicationInputSchemaVersion = 1 as const;
export const ReviewClaimAuditSchemaVersion = 1 as const;

export const MAX_REVIEW_REASON_CHARS = 4_000;
export const MAX_REVIEW_NOTE_CHARS = 2_000;
export const MAX_REVIEW_FEEDBACK_ITEMS = 256;
export const MAX_REVIEW_QUEUE_PAGE_SIZE = 100;
export const REVIEW_CLAIM_LEASE_MILLISECONDS = 10 * 60 * 1_000;

export const reviewSubmissionIdSchema = z.uuidv7();
export const reviewDecisionIdSchema = z.uuidv7();
export const releasePublicationIdSchema = z.uuidv7();
export const reviewClaimIdSchema = z.uuidv7();
export const releasePublicationStatusSchema = z.enum([
  'pending',
  'running',
  'failed',
  'succeeded',
]);

const packageIdSchemaV1 = z.union([
  dlcPackageSchemaV1.shape.id,
  modPackageSchemaV1.shape.id,
]);

export const reviewSubmissionLineageSchemaV1 = z.strictObject({
  submissionId: reviewSubmissionIdSchema,
  packageRecordId: z.uuidv7(),
  workItemId: z.uuidv7(),
  snapshotId: z.uuidv7(),
  snapshotHash: sha256Schema,
  validationRunId: z.uuidv7(),
  rulesetVersion: validationRulesetVersionSchema,
  rulesetManifestHash: sha256Schema,
  reportHash: sha256Schema,
  contentHash: sha256Schema,
  packageId: packageIdSchemaV1,
  version: packageVersionSchema,
});

export const reviewFeedbackInputSchemaV1 = z.strictObject({
  message: labelSchema.max(1_000),
  locator: validationLocatorSchemaV1,
  relatedLocators: z.array(validationLocatorSchemaV1).max(32).default([]),
});

const reviewFeedbackEnvelopeDataSchemaV1 = z.object(reviewFeedbackSchemaV1.shape);

export const reviewFeedbackEnvelopeSchemaV1 = createEnvelopeSchema(
  ReviewFeedbackSchemaVersion,
  reviewFeedbackEnvelopeDataSchemaV1,
);

export const reviewFeedbackCodec = createVersionedEnvelopeCodec({
  schemaVersion: ReviewFeedbackSchemaVersion,
  dataSchema: reviewFeedbackEnvelopeDataSchemaV1,
  persistedSchema: reviewFeedbackEnvelopeSchemaV1,
  migrate: (persisted) => persisted.data,
});

const reviewRejectionReadShapeV1 = {
  reason: labelSchema.max(MAX_REVIEW_REASON_CHARS),
  feedback: z.array(reviewFeedbackSchemaV1).max(MAX_REVIEW_FEEDBACK_ITEMS),
} as const;

const approveSubmissionDataSchemaV1 = z.object({
  submissionId: reviewSubmissionIdSchema,
  expectedSnapshotHash: sha256Schema,
  note: normalizedTextSchema.max(MAX_REVIEW_NOTE_CHARS).nullable(),
});

export const approveSubmissionCommandSchemaV1 = createEnvelopeSchema(
  WorkshopReviewProtocolSchemaVersion,
  approveSubmissionDataSchemaV1,
);

const rejectSubmissionDataSchemaV1 = z.object({
  submissionId: reviewSubmissionIdSchema,
  expectedSnapshotHash: sha256Schema,
  reason: labelSchema.max(MAX_REVIEW_REASON_CHARS),
  feedback: z.array(reviewFeedbackInputSchemaV1).max(MAX_REVIEW_FEEDBACK_ITEMS),
});

export const rejectSubmissionCommandSchemaV1 = createEnvelopeSchema(
  WorkshopReviewProtocolSchemaVersion,
  rejectSubmissionDataSchemaV1,
);

const getReviewSubmissionDataSchemaV1 = z.object({
  submissionId: reviewSubmissionIdSchema,
});

export const getReviewSubmissionCommandSchemaV1 = createEnvelopeSchema(
  WorkshopReviewProtocolSchemaVersion,
  getReviewSubmissionDataSchemaV1,
);

const getReviewAssetPreviewDataSchemaV1 = z.object({
  submissionId: reviewSubmissionIdSchema,
  assetId: assetIdSchema,
});

export const getReviewAssetPreviewCommandSchemaV1 = createEnvelopeSchema(
  WorkshopReviewProtocolSchemaVersion,
  getReviewAssetPreviewDataSchemaV1,
);

export const reviewDecisionDetailsDataSchemaV1 = z.discriminatedUnion('outcome', [
  z.object({
    outcome: z.literal('approved'),
    note: normalizedTextSchema.max(MAX_REVIEW_NOTE_CHARS).nullable(),
  }),
  z.object({
    outcome: z.literal('rejected'),
    ...reviewRejectionReadShapeV1,
  }),
]).superRefine((decision, context) => {
  if (decision.outcome !== 'rejected') return;
  const seen = new Set<string>();
  decision.feedback.forEach(({ feedbackId }, index) => {
    if (seen.has(feedbackId)) {
      context.addIssue({
        code: 'custom',
        path: ['feedback', index, 'feedbackId'],
        message: 'Review feedback IDs must be unique within a decision',
      });
    }
    seen.add(feedbackId);
  });
});

export const reviewDecisionDetailsEnvelopeSchemaV1 = createEnvelopeSchema(
  ReviewDecisionSchemaVersion,
  reviewDecisionDetailsDataSchemaV1,
);

export const reviewDecisionDetailsCodec = createVersionedEnvelopeCodec({
  schemaVersion: ReviewDecisionSchemaVersion,
  dataSchema: reviewDecisionDetailsDataSchemaV1,
  persistedSchema: reviewDecisionDetailsEnvelopeSchemaV1,
  migrate: (persisted) => persisted.data,
});

const reviewDecisionIdentityShape = {
  decisionId: reviewDecisionIdSchema,
  ...reviewSubmissionLineageSchemaV1.shape,
  reviewerProfileId: z.uuidv7(),
  reviewerEffectiveRole: workshopRoleSchema,
  detailsHash: sha256Schema,
  decidedAt: z.iso.datetime({ offset: true }),
} as const;

export const reviewDecisionReadModelSchemaV1 = z.discriminatedUnion('outcome', [
  z.object({
    ...reviewDecisionIdentityShape,
    outcome: z.literal('approved'),
    note: normalizedTextSchema.max(MAX_REVIEW_NOTE_CHARS).nullable(),
    releasePublication: z.strictObject({
      releasePublicationId: releasePublicationIdSchema,
      status: releasePublicationStatusSchema,
    }),
  }),
  z.object({
    ...reviewDecisionIdentityShape,
    outcome: z.literal('rejected'),
    ...reviewRejectionReadShapeV1,
  }),
]);

export const reviewDecisionResponseSchemaV1 = createEnvelopeSchema(
  WorkshopReviewProtocolSchemaVersion,
  reviewDecisionReadModelSchemaV1,
);

export const releasePublicationInputDataSchemaV1 = z.object({
  releasePublicationId: releasePublicationIdSchema,
  approvalDecisionId: reviewDecisionIdSchema,
  ...reviewSubmissionLineageSchemaV1.shape,
});

export const releasePublicationInputEnvelopeSchemaV1 = createEnvelopeSchema(
  ReleasePublicationInputSchemaVersion,
  releasePublicationInputDataSchemaV1,
);

export const releasePublicationInputCodec = createVersionedEnvelopeCodec({
  schemaVersion: ReleasePublicationInputSchemaVersion,
  dataSchema: releasePublicationInputDataSchemaV1,
  persistedSchema: releasePublicationInputEnvelopeSchemaV1,
  migrate: (persisted) => persisted.data,
});

export const reviewQueueCursorSchemaV1 = z.strictObject({
  submittedAt: z.iso.datetime({ offset: true }),
  submissionId: reviewSubmissionIdSchema,
});

const listReviewQueueDataSchemaV1 = z.object({
  packageType: z.enum(['all', 'dlc', 'mod']).default('all'),
  cursor: reviewQueueCursorSchemaV1.nullable().default(null),
  limit: z.number().int().min(1).max(MAX_REVIEW_QUEUE_PAGE_SIZE).default(30),
});

export const listReviewQueueQuerySchemaV1 = createEnvelopeSchema(
  WorkshopReviewProtocolSchemaVersion,
  listReviewQueueDataSchemaV1,
);

export const reviewQueueItemSchemaV1 = z.strictObject({
  ...reviewSubmissionLineageSchemaV1.shape,
  packageType: z.enum(['dlc', 'mod']),
  displayName: labelSchema,
  ownerProfileId: z.uuidv7().nullable(),
  submittedAt: z.iso.datetime({ offset: true }),
  advisoryClaim: z.strictObject({
    claimId: reviewClaimIdSchema,
    claimedByProfileId: z.uuidv7(),
    claimGeneration: z.number().int().positive().safe(),
    claimedAt: z.iso.datetime({ offset: true }),
    expiresAt: z.iso.datetime({ offset: true }),
  }).refine(
    ({ claimedAt, expiresAt }) => {
      const lease = Date.parse(expiresAt) - Date.parse(claimedAt);
      return lease > 0 && lease <= REVIEW_CLAIM_LEASE_MILLISECONDS;
    },
    {
      path: ['expiresAt'],
      message: 'Review claim expiry must be within the fixed advisory lease window',
    },
  ).nullable(),
}).superRefine(({ packageId, packageType }, context) => {
  if (!packageId.startsWith(`${packageType}:`)) {
    context.addIssue({
      code: 'custom',
      path: ['packageType'],
      message: 'Queue package type must match its immutable package ID',
    });
  }
}).superRefine(({ ownerProfileId, packageType }, context) => {
  const ownerMatchesType = packageType === 'dlc'
    ? ownerProfileId === null
    : ownerProfileId !== null;
  if (!ownerMatchesType) {
    context.addIssue({
      code: 'custom',
      path: ['ownerProfileId'],
      message: 'DLC queue items are ownerless while MOD queue items require an owner',
    });
  }
});

export const reviewQueueReadModelSchemaV1 = z.object({
  items: z.array(reviewQueueItemSchemaV1).max(MAX_REVIEW_QUEUE_PAGE_SIZE),
  nextCursor: reviewQueueCursorSchemaV1.nullable(),
});

export const reviewQueueResponseSchemaV1 = createEnvelopeSchema(
  WorkshopReviewProtocolSchemaVersion,
  reviewQueueReadModelSchemaV1,
);

const acquireReviewClaimDataSchemaV1 = z.object({
  submissionId: reviewSubmissionIdSchema,
  expectedSnapshotHash: sha256Schema,
});

/** Advisory only: a claim never grants or withholds review authorization. */
export const acquireReviewClaimCommandSchemaV1 = createEnvelopeSchema(
  WorkshopReviewProtocolSchemaVersion,
  acquireReviewClaimDataSchemaV1,
);

const releaseReviewClaimDataSchemaV1 = z.object({
  submissionId: reviewSubmissionIdSchema,
  claimId: reviewClaimIdSchema,
  claimGeneration: z.number().int().positive().safe(),
});

export const releaseReviewClaimCommandSchemaV1 = createEnvelopeSchema(
  WorkshopReviewProtocolSchemaVersion,
  releaseReviewClaimDataSchemaV1,
);

export const reviewClaimReadModelSchemaV1 = reviewQueueItemSchemaV1.shape.advisoryClaim
  .unwrap();

export const reviewClaimResponseSchemaV1 = createEnvelopeSchema(
  WorkshopReviewProtocolSchemaVersion,
  z.object({
    submissionId: reviewSubmissionIdSchema,
    advisoryClaim: reviewClaimReadModelSchemaV1.nullable(),
  }),
);

export const reviewClaimAuditDataSchemaV1 = z.object({
  action: z.enum(['acquire', 'renew', 'takeover', 'release']),
  submissionId: reviewSubmissionIdSchema,
  claimId: reviewClaimIdSchema,
  generation: z.number().int().positive().safe(),
  reviewerProfileId: z.uuidv7(),
});

export const reviewClaimAuditEnvelopeSchemaV1 = createEnvelopeSchema(
  ReviewClaimAuditSchemaVersion,
  reviewClaimAuditDataSchemaV1,
);

export const reviewClaimAuditCodec = createVersionedEnvelopeCodec({
  schemaVersion: ReviewClaimAuditSchemaVersion,
  dataSchema: reviewClaimAuditDataSchemaV1,
  persistedSchema: reviewClaimAuditEnvelopeSchemaV1,
  migrate: (persisted) => persisted.data,
});

export const reviewValidationStaleReasonSchemaV1 = z.enum([
  'ruleset_changed',
  'catalog_changed',
]);

export const reviewValidationEvidenceSchemaV1 = z.strictObject({
  isStale: z.boolean(),
  staleReasons: z.array(reviewValidationStaleReasonSchemaV1).max(2),
}).superRefine((evidence, context) => {
  if (
    evidence.isStale !== (evidence.staleReasons.length > 0)
    || new Set(evidence.staleReasons).size !== evidence.staleReasons.length
  ) {
    context.addIssue({
      code: 'custom',
      message: 'Validation evidence staleness must match unique stable reasons',
    });
  }
});

export const reviewSubmissionDetailReadModelSchemaV1 = z.object({
  submission: reviewQueueItemSchemaV1,
  content: submissionContentEnvelopeSchemaV1,
  validationReport: createEnvelopeSchema(
    ValidationExecutionReportSchemaVersion,
    passingValidationExecutionReportSchemaV1,
  ),
  decision: reviewDecisionReadModelSchemaV1.nullable(),
  diff: reviewDiffDataSchemaV1,
  resolutionEvidence: prePublicationCandidateResolutionSchemaV1,
  validationEvidence: reviewValidationEvidenceSchemaV1,
}).superRefine(({ submission, content, validationReport, decision, diff }, context) => {
  const report = validationReport.data;
  if (
    content.data.package.id !== submission.packageId
    || content.data.package.version !== submission.version
    || content.data.package.displayName !== submission.displayName
  ) {
    context.addIssue({
      code: 'custom',
      path: ['content'],
      message: 'Review content must match the immutable submission package identity',
    });
  }
  if (
    diff.currentPackage.id !== submission.packageId
    || diff.currentPackage.version !== submission.version
  ) {
    context.addIssue({
      code: 'custom',
      path: ['diff'],
      message: 'Review diff must target the immutable submission package identity',
    });
  }
  if (
    report.validationRunId !== submission.validationRunId
    || report.snapshotId !== submission.snapshotId
    || report.snapshotHash !== submission.snapshotHash
    || report.rulesetVersion !== submission.rulesetVersion
    || report.rulesetManifestHash !== submission.rulesetManifestHash
  ) {
    context.addIssue({
      code: 'custom',
      path: ['validationReport'],
      message: 'Review report must match the immutable submission validation lineage',
    });
  }
  if (
    decision !== null
    && (
      decision.submissionId !== submission.submissionId
      || decision.packageRecordId !== submission.packageRecordId
      || decision.workItemId !== submission.workItemId
      || decision.snapshotId !== submission.snapshotId
      || decision.snapshotHash !== submission.snapshotHash
      || decision.validationRunId !== submission.validationRunId
      || decision.rulesetVersion !== submission.rulesetVersion
      || decision.rulesetManifestHash !== submission.rulesetManifestHash
      || decision.reportHash !== submission.reportHash
      || decision.contentHash !== submission.contentHash
      || decision.packageId !== submission.packageId
      || decision.version !== submission.version
    )
  ) {
    context.addIssue({
      code: 'custom',
      path: ['decision'],
      message: 'Review decision must match the immutable submission lineage',
    });
  }
});

export const reviewSubmissionDetailResponseSchemaV1 = createEnvelopeSchema(
  WorkshopReviewProtocolSchemaVersion,
  reviewSubmissionDetailReadModelSchemaV1,
);

export const submissionRejectionReadModelSchemaV1 = z.object({
  decisionId: reviewDecisionIdSchema,
  ...reviewSubmissionLineageSchemaV1.shape,
  ...reviewRejectionReadShapeV1,
  decidedAt: z.iso.datetime({ offset: true }),
});

export const submissionRejectionResponseSchemaV1 = createEnvelopeSchema(
  WorkshopReviewProtocolSchemaVersion,
  submissionRejectionReadModelSchemaV1,
);

const createRejectedRevisionDataSchemaV1 = z.object({
  submissionId: reviewSubmissionIdSchema,
  expectedSnapshotHash: sha256Schema,
});

export const createRejectedRevisionCommandSchemaV1 = createEnvelopeSchema(
  WorkshopReviewProtocolSchemaVersion,
  createRejectedRevisionDataSchemaV1,
);

export const rejectedRevisionReadModelSchemaV1 = z.object({
  revisedFromSubmissionId: reviewSubmissionIdSchema,
  packageRecordId: z.uuidv7(),
  workItemId: z.uuidv7(),
  draftId: z.uuidv7(),
  revision: z.literal(0),
  ...reviewRejectionReadShapeV1,
  createdAt: z.iso.datetime({ offset: true }),
});

export const rejectedRevisionResponseSchemaV1 = createEnvelopeSchema(
  WorkshopReviewProtocolSchemaVersion,
  rejectedRevisionReadModelSchemaV1,
);

export const workshopReviewErrorCodeSchema = z.enum([
  'SUBMISSION_NOT_FOUND',
  'SUBMISSION_NOT_REVIEWABLE',
  'SUBMISSION_ALREADY_DECIDED',
  'SUBMISSION_SNAPSHOT_CONFLICT',
  'REVIEW_FORBIDDEN',
  'REVIEW_DEPENDENCY_INVALID',
  'REVIEW_FEEDBACK_LOCATOR_INVALID',
  'REVIEW_REVISION_CONFLICT',
  'REVIEW_CLAIM_CONFLICT',
  'REVIEW_DATA_INTEGRITY_FAILED',
  'REVIEW_INFRASTRUCTURE_FAILED',
]);

export class WorkshopReviewError extends Error {
  constructor(
    readonly code: z.infer<typeof workshopReviewErrorCodeSchema>,
    message: string,
  ) {
    super(message);
    this.name = 'WorkshopReviewError';
  }
}

export type ReviewSubmissionLineageV1 = z.infer<typeof reviewSubmissionLineageSchemaV1>;
export type ReviewFeedbackInputV1 = z.infer<typeof reviewFeedbackInputSchemaV1>;
export type ApproveSubmissionCommandV1 = z.infer<typeof approveSubmissionCommandSchemaV1>;
export type RejectSubmissionCommandV1 = z.infer<typeof rejectSubmissionCommandSchemaV1>;
export type GetReviewSubmissionCommandV1 = z.infer<
  typeof getReviewSubmissionCommandSchemaV1
>;
export type GetReviewAssetPreviewCommandV1 = z.infer<
  typeof getReviewAssetPreviewCommandSchemaV1
>;
export type ReviewDecisionDetailsDataV1 = z.infer<
  typeof reviewDecisionDetailsDataSchemaV1
>;
export type ReviewDecisionReadModelV1 = z.infer<typeof reviewDecisionReadModelSchemaV1>;
export type ReleasePublicationInputDataV1 = z.infer<
  typeof releasePublicationInputDataSchemaV1
>;
export type ReleasePublicationStatus = z.infer<typeof releasePublicationStatusSchema>;
export type ListReviewQueueQueryV1 = z.infer<typeof listReviewQueueQuerySchemaV1>;
export type ReviewQueueItemV1 = z.infer<typeof reviewQueueItemSchemaV1>;
export type ReviewQueueReadModelV1 = z.infer<typeof reviewQueueReadModelSchemaV1>;
export type AcquireReviewClaimCommandV1 = z.infer<
  typeof acquireReviewClaimCommandSchemaV1
>;
export type ReleaseReviewClaimCommandV1 = z.infer<
  typeof releaseReviewClaimCommandSchemaV1
>;
export type ReviewClaimReadModelV1 = z.infer<typeof reviewClaimReadModelSchemaV1>;
export type ReviewClaimAuditDataV1 = z.infer<typeof reviewClaimAuditDataSchemaV1>;
export type ReviewSubmissionDetailReadModelV1 = z.infer<
  typeof reviewSubmissionDetailReadModelSchemaV1
>;
export type ReviewValidationEvidenceV1 = z.infer<
  typeof reviewValidationEvidenceSchemaV1
>;
export type SubmissionRejectionReadModelV1 = z.infer<
  typeof submissionRejectionReadModelSchemaV1
>;
export type CreateRejectedRevisionCommandV1 = z.infer<
  typeof createRejectedRevisionCommandSchemaV1
>;
export type RejectedRevisionReadModelV1 = z.infer<typeof rejectedRevisionReadModelSchemaV1>;
export type WorkshopReviewErrorCode = z.infer<typeof workshopReviewErrorCodeSchema>;
