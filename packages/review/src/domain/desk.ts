import { createEnvelopeSchema } from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

import { WORKSHOP_PACKAGE_TYPES, workshopPackageTypeOf } from '@daoyuan/content/workshop-identity';
import { workshopNormalizedLabelSchema } from '@daoyuan/domain/dymod/content-text';
import { packageTypeSchemaV1, packageVersionSchema } from '@daoyuan/domain/mod-content/manifest';
import { packageIdSchemaV1 } from '@daoyuan/domain/mod-content/primitives';
import {
  WORKSHOP_PUBLICATION_HTTP_SCHEMA_VERSION,
  workshopPublicationOperationSchema,
  workshopPublicationOperationsCursorSchema,
} from '@daoyuan/publication/domain/browser-transport';
import { releasePublicationIdSchema } from '@daoyuan/publication/domain/release-publication';
import { workshopPublisherReferenceSchemaV1 } from '@daoyuan/workshop-governance/identity/domain';

import {
  MAX_REVIEW_QUEUE_PAGE_SIZE,
  refineReviewDeskPageSize,
  reviewSubmissionIdSchema,
  WorkshopReviewProtocolSchemaVersion,
} from './contracts';
import { reviewPresenceReviewersSchemaV1 } from './presence';
import { reviewAllowedPackageTypesSchemaV1 } from './transport';

/** The most publication tasks one desk page lists, matching the publication operations read. */
export const MAX_REVIEW_PUBLICATION_TASKS_PAGE_SIZE = 50;

/**
 * The approval that started a publication, as the desk names it: the work's title from the
 * approved submission, its publisher (official DLC has none), and the reviewer who approved it.
 * Accounts are named by publisher ID, name and @username, never by internal profile ID.
 */
export const reviewPublicationApprovalSchemaV1 = z.strictObject({
  releasePublicationId: releasePublicationIdSchema,
  submissionId: reviewSubmissionIdSchema,
  displayName: workshopNormalizedLabelSchema,
  publisher: workshopPublisherReferenceSchemaV1.nullable(),
  decidedAt: z.iso.datetime({ offset: true }),
  reviewer: workshopPublisherReferenceSchemaV1,
});

/** A publication task on the desk: the publication's state with the approval that started it. */
export const reviewPublicationTaskSchemaV1 = z.strictObject({
  operation: workshopPublicationOperationSchema,
  approval: reviewPublicationApprovalSchemaV1.omit({ releasePublicationId: true }),
}).superRefine(({ operation, approval }, context) => {
  if ((operation.packageType === 'dlc') !== (approval.publisher === null)) {
    context.addIssue({
      code: 'custom',
      path: ['approval', 'publisher'],
      message: 'Official DLC has no publisher while a MOD names its own',
    });
  }
});

export const reviewPublicationTasksSchemaV1 = z.strictObject({
  items: z.array(reviewPublicationTaskSchemaV1).max(MAX_REVIEW_PUBLICATION_TASKS_PAGE_SIZE),
  nextCursor: workshopPublicationOperationsCursorSchema.nullable(),
});

/**
 * The desk's Publishing tab. A first-party page projection (schema evolution §2.1): it replaced
 * the bare publication operations response in place, keeping its envelope version, so the shipped
 * bytes without approvals are rejected and an open page refreshes.
 */
export const reviewPublicationTasksResponseSchemaV1 = createEnvelopeSchema(
  WORKSHOP_PUBLICATION_HTTP_SCHEMA_VERSION,
  reviewPublicationTasksSchemaV1,
);

/** The Decided tab lists the decisions of this many days, newest first. */
export const REVIEW_DECIDED_WINDOW_DAYS = 30;

export const reviewDecisionsCursorSchemaV1 = z.strictObject({
  decidedAt: z.iso.datetime({ offset: true }),
  decisionId: z.uuidv7(),
});

export const listReviewDecisionsQuerySchemaV1 = createEnvelopeSchema(
  WorkshopReviewProtocolSchemaVersion,
  z.object({
    packageType: z.enum(['all', ...WORKSHOP_PACKAGE_TYPES]).default('all'),
    cursor: reviewDecisionsCursorSchemaV1.nullable().default(null),
    limit: z.number().int().min(1).max(MAX_REVIEW_QUEUE_PAGE_SIZE).default(30),
  }),
);

/**
 * A decided submission on the desk: the work and version, its publisher (official DLC has
 * none), the outcome, and the reviewer who decided it, named by publisher ID, name and @username.
 */
export const reviewDecidedItemSchemaV1 = z.strictObject({
  decisionId: z.uuidv7(),
  submissionId: reviewSubmissionIdSchema,
  packageId: packageIdSchemaV1,
  packageType: packageTypeSchemaV1,
  version: packageVersionSchema,
  displayName: workshopNormalizedLabelSchema,
  publisher: workshopPublisherReferenceSchemaV1.nullable(),
  outcome: z.enum(['approved', 'rejected']),
  decidedAt: z.iso.datetime({ offset: true }),
  reviewer: workshopPublisherReferenceSchemaV1,
}).superRefine(({ packageId, packageType, publisher }, context) => {
  if (workshopPackageTypeOf(packageId) !== packageType) {
    context.addIssue({
      code: 'custom',
      path: ['packageType'],
      message: 'Decided package type must match its immutable package ID',
    });
  }
  if ((packageType === 'dlc') !== (publisher === null)) {
    context.addIssue({
      code: 'custom',
      path: ['publisher'],
      message: 'Official DLC has no publisher while a MOD names its own',
    });
  }
});

/**
 * A decision on the page whose submission summary or joined names failed verification, named only
 * by its relational identity. The desk lists it without a review link.
 */
export const reviewUnavailableDecisionSchemaV1 = z.strictObject({
  decisionId: z.uuidv7(),
  submissionId: reviewSubmissionIdSchema,
  decidedAt: z.iso.datetime({ offset: true }),
});

const reviewDecisionsReadModelShapeV1 = {
  items: z.array(reviewDecidedItemSchemaV1).max(MAX_REVIEW_QUEUE_PAGE_SIZE),
  unavailable: z.array(reviewUnavailableDecisionSchemaV1).max(MAX_REVIEW_QUEUE_PAGE_SIZE),
  nextCursor: reviewDecisionsCursorSchemaV1.nullable(),
};

export const reviewDecisionsReadModelSchemaV1 = z.strictObject(reviewDecisionsReadModelShapeV1)
  .superRefine(refineReviewDeskPageSize);

export const reviewDecisionsTransportSchemaV1 = z.strictObject({
  allowedPackageTypes: reviewAllowedPackageTypesSchemaV1,
  ...reviewDecisionsReadModelShapeV1,
  /** Added in place; a response from before has none. */
  unavailable: reviewDecisionsReadModelShapeV1.unavailable.default([]),
}).superRefine(refineReviewDeskPageSize);

/** The desk's Decided tab, a new first-party page projection. */
export const reviewDecisionsResponseSchemaV1 = createEnvelopeSchema(
  WorkshopReviewProtocolSchemaVersion,
  reviewDecisionsTransportSchemaV1,
);

/**
 * A submission page's heartbeat reply: the other reviewers who have the submission open, most
 * recently seen first. A new first-party page projection; a decided submission records no one.
 */
export const reviewSubmissionPresenceSchemaV1 = z.strictObject({
  others: reviewPresenceReviewersSchemaV1,
});

export const reviewSubmissionPresenceResponseSchemaV1 = createEnvelopeSchema(
  WorkshopReviewProtocolSchemaVersion,
  reviewSubmissionPresenceSchemaV1,
);

export type ListReviewDecisionsQueryV1 = z.infer<typeof listReviewDecisionsQuerySchemaV1>;
export type ReviewDecidedItemV1 = z.infer<typeof reviewDecidedItemSchemaV1>;
export type ReviewDecisionsReadModelV1 = z.infer<typeof reviewDecisionsReadModelSchemaV1>;
export type ReviewDecisionsTransportV1 = z.infer<typeof reviewDecisionsTransportSchemaV1>;
export type ReviewUnavailableDecisionV1 = z.infer<typeof reviewUnavailableDecisionSchemaV1>;
export type ReviewPublicationApprovalV1 = z.infer<typeof reviewPublicationApprovalSchemaV1>;
export type ReviewPublicationTaskV1 = z.infer<typeof reviewPublicationTaskSchemaV1>;
export type ReviewPublicationTasksV1 = z.infer<typeof reviewPublicationTasksSchemaV1>;
export type ReviewSubmissionPresenceV1 = z.infer<typeof reviewSubmissionPresenceSchemaV1>;
