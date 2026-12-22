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
import { WORKSHOP_PACKAGE_TYPES, workshopPackageTypeOf, type WorkshopPackageType } from '@daoyuan/content/workshop-identity';
import {
  reviewFeedbackSchemaV1,
} from './feedback';
import { reviewPresenceReviewersSchemaV1 } from './presence';
import {
  validationLocatorSchemaV1,
} from '@daoyuan/rules/findings';
import {
  workshopPublisherReferenceSchemaV1,
  workshopRoleSchema,
} from '@daoyuan/workshop-governance/identity/domain';
import {
  releasePublicationIdSchema,
  releasePublicationStatusSchema,
} from '@daoyuan/publication/domain/release-publication';
import { validationRulesetVersionSchema } from '@daoyuan/validation/domain';

export const WorkshopReviewProtocolSchemaVersion = 1 as const;
const ReviewDecisionSchemaVersion = 1 as const;

export const MAX_REVIEW_REASON_CHARS = 4_000;
export const MAX_REVIEW_FEEDBACK_MESSAGE_CHARS = 1_000;
export const MAX_REVIEW_NOTE_CHARS = 2_000;
export const MAX_REVIEW_FEEDBACK_ITEMS = 256;
export const MAX_REVIEW_QUEUE_PAGE_SIZE = 100;
/** The rows a Waiting or Decided page lists when its address names no limit. */
export const DEFAULT_REVIEW_DESK_PAGE_SIZE = 30;

export const reviewSubmissionIdSchema = z.uuidv7();
const reviewDecisionIdSchema = z.uuidv7();

/**
 * The facts that bind a submission to its validated snapshot. Parsing a queue
 * item, a relational row or a publication's source lineage picks exactly these.
 */
export const reviewSubmissionLineageSchemaV1 = z.object({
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

/** The path parameters of one submission's routes. */
export const reviewSubmissionParametersSchema = z.object({
  submissionId: reviewSubmissionIdSchema,
});

/** The path parameters of one submitted image's preview. */
export const reviewAssetPreviewParametersSchema = reviewSubmissionParametersSchema.extend({
  assetId: assetIdSchema,
});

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
  limit: z.number().int().min(1).max(MAX_REVIEW_QUEUE_PAGE_SIZE).default(DEFAULT_REVIEW_DESK_PAGE_SIZE),
});

export const listReviewQueueQuerySchemaV1 = createEnvelopeSchema(
  WorkshopReviewProtocolSchemaVersion,
  listReviewQueueDataSchemaV1,
);

/** A package ID names its type; every row that repeats the type must agree. */
export function refinePackageTypeById(
  packageId: string,
  packageType: WorkshopPackageType,
  context: z.RefinementCtx,
): void {
  if (workshopPackageTypeOf(packageId) !== packageType) {
    context.addIssue({
      code: 'custom',
      path: ['packageType'],
      message: 'The package type must match its immutable package ID',
    });
  }
}

/** Official DLC has no owner while a MOD names its own, whichever way a row names it. */
export function refineOwnerByPackageType(
  packageType: WorkshopPackageType,
  owner: unknown,
  context: z.RefinementCtx,
  path: PropertyKey[],
): void {
  if ((packageType === 'dlc') !== (owner === null)) {
    context.addIssue({
      code: 'custom',
      path,
      message: 'Official DLC has no owner while a MOD names its own',
    });
  }
}

export const reviewQueueItemSchemaV1 = z.strictObject({
  ...reviewSubmissionLineageSchemaV1.shape,
  packageType: packageTypeSchemaV1,
  displayName: workshopNormalizedLabelSchema,
  ownerProfileId: z.uuidv7().nullable(),
  submittedAt: z.iso.datetime({ offset: true }),
}).superRefine(({ packageId, packageType, ownerProfileId }, context) => {
  refinePackageTypeById(packageId, packageType, context);
  refineOwnerByPackageType(packageType, ownerProfileId, context, ['ownerProfileId']);
});

export const reviewValidationStaleReasonSchemaV1 = z.enum([
  'ruleset_changed',
  'catalog_changed',
]);

/** Why a frozen submission's checks no longer hold; its content cannot change, so only these can. */
export function reviewValidationStaleReasons(
  validated: Readonly<{ rulesetVersion: string; catalogHash: string | null }>,
  current: Readonly<{ rulesetVersion: string; catalogHash: string }>,
): z.infer<typeof reviewValidationStaleReasonSchemaV1>[] {
  const reasons: z.infer<typeof reviewValidationStaleReasonSchemaV1>[] = [];
  if (validated.rulesetVersion !== current.rulesetVersion) reasons.push('ruleset_changed');
  if (validated.catalogHash !== current.catalogHash) reasons.push('catalog_changed');
  return reasons;
}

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
  refineOwnerByPackageType(submission.packageType, publisher, context, ['publisher']);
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
