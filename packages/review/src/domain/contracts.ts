import {
  createEnvelopeSchema,
  createSingleVersionEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

import {
  assetIdSchema,
  sha256Schema,
  packageIdSchemaV1,
} from '@daoyuan/domain/mod-content/primitives';
import { workshopNormalizedLabelSchema } from '@daoyuan/domain/dymod/content-text';
import { normalizedTextSchema } from '@daoyuan/schema/text';
import { packageTypeSchemaV1, packageVersionSchema } from '@daoyuan/domain/mod-content/manifest';
import { WORKSHOP_PACKAGE_TYPES, workshopPackageTypeOf } from '@daoyuan/content/workshop-identity';
import {
  reviewFeedbackSchemaV1,
} from './feedback';
import { reviewPresenceReviewersSchemaV1 } from './presence';
import {
  validationLocatorSchemaV1,
} from '@daoyuan/rules/findings';
import { reviewDiffDataSchemaV1 } from '@daoyuan/domain/content-diff';
import {
  workshopPublisherReferenceSchemaV1,
  workshopRoleSchema,
} from '@daoyuan/workshop-governance/identity/domain';
import {
  releasePublicationIdSchema,
  releasePublicationStatusSchema,
} from '@daoyuan/publication/domain/release-publication';
import { prePublicationCandidateResolutionSchemaV1 } from '@daoyuan/domain/resolution';
import {
  passingValidationExecutionReportSchemaV1,
  ValidationExecutionReportSchemaVersion,
  validationRulesetVersionSchema,
} from '@daoyuan/validation/domain';
import {
  submissionContentEnvelopeSchemaV1,
  submissionContentCodec,
} from '@daoyuan/domain/submission/content';

export const WorkshopReviewProtocolSchemaVersion = 1 as const;
const ReviewDecisionSchemaVersion = 1 as const;
const ReviewFeedbackSchemaVersion = 1 as const;

export const MAX_REVIEW_REASON_CHARS = 4_000;
export const MAX_REVIEW_FEEDBACK_MESSAGE_CHARS = 1_000;
export const MAX_REVIEW_NOTE_CHARS = 2_000;
export const MAX_REVIEW_FEEDBACK_ITEMS = 256;
export const MAX_REVIEW_QUEUE_PAGE_SIZE = 100;

export const reviewSubmissionIdSchema = z.uuidv7();
const reviewDecisionIdSchema = z.uuidv7();

export const reviewSubmissionLineageSchemaV1 = z.strictObject({
  submissionId: reviewSubmissionIdSchema,
  packageRecordId: z.uuidv7(),
  workItemId: z.uuidv7(),
  snapshotId: z.uuidv7(),
  snapshotHash: sha256Schema,
  validationRunId: z.uuidv7(),
  rulesetVersion: validationRulesetVersionSchema,
  reportHash: sha256Schema,
  contentHash: sha256Schema,
  packageId: packageIdSchemaV1,
  version: packageVersionSchema,
});

const reviewFeedbackInputSchemaV1 = z.strictObject({
  message: workshopNormalizedLabelSchema.max(MAX_REVIEW_FEEDBACK_MESSAGE_CHARS),
  locator: validationLocatorSchemaV1,
  relatedLocators: z.array(validationLocatorSchemaV1).max(32).default([]),
});

const reviewFeedbackEnvelopeDataSchemaV1 = z.object(reviewFeedbackSchemaV1.shape);

export const reviewFeedbackCodec = createSingleVersionEnvelopeCodec({
  schemaVersion: ReviewFeedbackSchemaVersion,
  dataSchema: reviewFeedbackEnvelopeDataSchemaV1,
});

const reviewRejectionReadShapeV1 = {
  reason: workshopNormalizedLabelSchema.max(MAX_REVIEW_REASON_CHARS),
  feedback: z.array(reviewFeedbackSchemaV1).max(MAX_REVIEW_FEEDBACK_ITEMS),
} as const;

export const reviewDecisionActionSchemaV1 = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('approve'),
    note: normalizedTextSchema.max(MAX_REVIEW_NOTE_CHARS).nullable().default(null),
  }),
  z.object({
    action: z.literal('reject'),
    reason: workshopNormalizedLabelSchema.max(MAX_REVIEW_REASON_CHARS),
    feedback: z.array(reviewFeedbackInputSchemaV1)
      .max(MAX_REVIEW_FEEDBACK_ITEMS)
      .default([]),
  }),
]);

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

const reviewDecisionDetailsDataSchemaV1 = z.discriminatedUnion('outcome', [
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

export const reviewDecisionDetailsCodec = createSingleVersionEnvelopeCodec({
  schemaVersion: ReviewDecisionSchemaVersion,
  dataSchema: reviewDecisionDetailsDataSchemaV1,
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

export const reviewQueueCursorSchemaV1 = z.strictObject({
  submittedAt: z.iso.datetime({ offset: true }),
  submissionId: reviewSubmissionIdSchema,
});

/** Waiting longer than this is past the review target and joins the overdue lane. */
export const REVIEW_QUEUE_OVERDUE_HOURS = 48;

/**
 * The desk's triage lanes over waiting submissions: all of them, those waiting past the review
 * target, those whose checks changed since submission (they are rechecked at approval), and those
 * that carry Tavern Helper scripts, whose advisory analysis a reviewer reads first.
 */
export const reviewQueueLaneSchemaV1 = z.enum(['all', 'overdue', 'stale', 'scripts']);

const listReviewQueueDataSchemaV1 = z.object({
  packageType: z.enum(['all', ...WORKSHOP_PACKAGE_TYPES]).default('all'),
  lane: reviewQueueLaneSchemaV1.default('all'),
  /** Queue pages run oldest first; the cursor is the last row shown. */
  cursor: reviewQueueCursorSchemaV1.nullable().default(null),
  limit: z.number().int().min(1).max(MAX_REVIEW_QUEUE_PAGE_SIZE).default(30),
});

export const listReviewQueueQuerySchemaV1 = createEnvelopeSchema(
  WorkshopReviewProtocolSchemaVersion,
  listReviewQueueDataSchemaV1,
);

export const reviewQueueItemSchemaV1 = z.strictObject({
  ...reviewSubmissionLineageSchemaV1.shape,
  packageType: packageTypeSchemaV1,
  displayName: workshopNormalizedLabelSchema,
  ownerProfileId: z.uuidv7().nullable(),
  submittedAt: z.iso.datetime({ offset: true }),
}).superRefine(({ packageId, packageType }, context) => {
  if (workshopPackageTypeOf(packageId) !== packageType) {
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

export const reviewValidationStaleReasonSchemaV1 = z.enum([
  'ruleset_changed',
  'catalog_changed',
]);

const reviewCountSchema = z.number().int().nonnegative().safe();

/**
 * What a queue row shows beside the submission, all read in the queue's one query: the work's
 * publisher (official DLC has none), the released version an update builds on (null for a new
 * work), the submission-time validation counts and why they no longer hold, how many images,
 * Tavern Helper scripts and regex scripts the submission carries, and the reviewers who have it
 * open. A passing report gates every submission, so it carries no errors.
 */
export const reviewQueueRowSchemaV1 = z.strictObject({
  submission: reviewQueueItemSchemaV1,
  publisher: workshopPublisherReferenceSchemaV1.nullable(),
  baseVersion: packageVersionSchema.nullable(),
  checks: z.strictObject({
    warningCount: reviewCountSchema,
    infoCount: reviewCountSchema,
    staleReasons: z.array(reviewValidationStaleReasonSchemaV1).max(2),
  }),
  contents: z.strictObject({
    imageCount: reviewCountSchema,
    scriptCount: reviewCountSchema,
    regexCount: reviewCountSchema,
  }),
  reviewers: reviewPresenceReviewersSchemaV1,
}).superRefine(({ submission, publisher }, context) => {
  if ((submission.packageType === 'dlc') !== (publisher === null)) {
    context.addIssue({
      code: 'custom',
      path: ['publisher'],
      message: 'Official DLC has no publisher while a MOD names its own',
    });
  }
});

/** How many waiting submissions each triage lane holds under the current type filter. */
export const reviewQueueLaneCountsSchemaV1 = z.strictObject({
  waiting: reviewCountSchema,
  overdue: reviewCountSchema,
  stale: reviewCountSchema,
  scripts: reviewCountSchema,
});

/**
 * A waiting submission on the page whose stored summary or joined names failed verification. The
 * desk names it only by its relational identity and offers no review link, so one unverifiable
 * row neither hides the rest of the page nor disappears from it.
 */
export const reviewUnavailableQueueItemSchemaV1 = z.strictObject({
  submissionId: reviewSubmissionIdSchema,
  submittedAt: z.iso.datetime({ offset: true }),
});

/** Bounds a desk page whose rows are split between verified items and unavailable ones. */
export function refineReviewDeskPageSize(
  page: Readonly<{ items: readonly unknown[]; unavailable: readonly unknown[] }>,
  context: z.RefinementCtx,
): void {
  if (page.items.length + page.unavailable.length > MAX_REVIEW_QUEUE_PAGE_SIZE) {
    context.addIssue({
      code: 'custom',
      path: ['unavailable'],
      message: 'A desk page lists at most one page of rows',
    });
  }
}

export const reviewQueueReadModelSchemaV1 = z.object({
  lanes: reviewQueueLaneCountsSchemaV1,
  items: z.array(reviewQueueRowSchemaV1).max(MAX_REVIEW_QUEUE_PAGE_SIZE),
  unavailable: z.array(reviewUnavailableQueueItemSchemaV1).max(MAX_REVIEW_QUEUE_PAGE_SIZE),
  nextCursor: reviewQueueCursorSchemaV1.nullable(),
}).superRefine(refineReviewDeskPageSize);

const reviewValidationEvidenceSchemaV1 = z.strictObject({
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

const reviewSubmissionDetailReadModelBaseSchemaV1 = z.object({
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
});
const reviewSubmissionDetailReadModelBaseSchemaV2 = reviewSubmissionDetailReadModelBaseSchemaV1.extend({ content: submissionContentCodec.decodedSchema });
function refineReviewSubmissionLineage(
  { submission, content, validationReport, decision, diff }: z.infer<typeof reviewSubmissionDetailReadModelBaseSchemaV1> | z.infer<typeof reviewSubmissionDetailReadModelBaseSchemaV2>,
  context: z.RefinementCtx,
) {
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
}

export const reviewSubmissionDetailReadModelSchemaV2 = reviewSubmissionDetailReadModelBaseSchemaV2.superRefine(refineReviewSubmissionLineage);
export type ReviewSubmissionDetailReadModelV2 = z.infer<typeof reviewSubmissionDetailReadModelSchemaV2>;

export const submissionRejectionReadModelSchemaV1 = z.object({
  decisionId: reviewDecisionIdSchema,
  ...reviewSubmissionLineageSchemaV1.shape,
  ...reviewRejectionReadShapeV1,
  decidedAt: z.iso.datetime({ offset: true }),
});

export const rejectedRevisionReadModelSchemaV1 = z.object({
  revisedFromSubmissionId: reviewSubmissionIdSchema,
  packageRecordId: z.uuidv7(),
  workItemId: z.uuidv7(),
  draftId: z.uuidv7(),
  revision: z.literal(0),
  ...reviewRejectionReadShapeV1,
  createdAt: z.iso.datetime({ offset: true }),
});

export const workshopReviewErrorCodeSchema = z.enum([
  'SUBMISSION_NOT_FOUND',
  'SUBMISSION_NOT_REVIEWABLE',
  'SUBMISSION_ALREADY_DECIDED',
  'SUBMISSION_SNAPSHOT_CONFLICT',
  'REVIEW_FORBIDDEN',
  'REVIEW_OWNER_INELIGIBLE',
  'REVIEW_DEPENDENCY_INVALID',
  'REVIEW_FEEDBACK_LOCATOR_INVALID',
  'REVIEW_REVISION_CONFLICT',
  'REVIEW_DATA_INTEGRITY_FAILED',
  'REVIEW_INFRASTRUCTURE_FAILED',
]);

export class WorkshopReviewError extends Error {
  constructor(
    readonly code: z.infer<typeof workshopReviewErrorCodeSchema>,
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = 'WorkshopReviewError';
  }
}

export type ReviewSubmissionLineageV1 = z.infer<typeof reviewSubmissionLineageSchemaV1>;
type ReviewDecisionActionV1 = z.infer<typeof reviewDecisionActionSchemaV1>;
export type ReviewDecisionCommandV1 = Readonly<ReviewDecisionActionV1 & {
  submissionId: z.infer<typeof reviewSubmissionIdSchema>;
  expectedSnapshotHash: z.infer<typeof sha256Schema>;
}>;
export type ReviewDecisionDetailsDataV1 = z.infer<
  typeof reviewDecisionDetailsDataSchemaV1
>;
export type ReviewDecisionReadModelV1 = z.infer<typeof reviewDecisionReadModelSchemaV1>;
export type ListReviewQueueQueryV1 = z.infer<typeof listReviewQueueQuerySchemaV1>;
export type ReviewQueueItemV1 = z.infer<typeof reviewQueueItemSchemaV1>;
export type ReviewQueueReadModelV1 = z.infer<typeof reviewQueueReadModelSchemaV1>;
export type ReviewQueueRowV1 = z.infer<typeof reviewQueueRowSchemaV1>;
export type ReviewUnavailableQueueItemV1 = z.infer<typeof reviewUnavailableQueueItemSchemaV1>;
export type SubmissionRejectionReadModelV1 = z.infer<
  typeof submissionRejectionReadModelSchemaV1
>;
export type RejectedRevisionReadModelV1 = z.infer<typeof rejectedRevisionReadModelSchemaV1>;
export type WorkshopReviewErrorCode = z.infer<typeof workshopReviewErrorCodeSchema>;

export type ReviewQueueLaneV1 = z.infer<typeof reviewQueueLaneSchemaV1>;
