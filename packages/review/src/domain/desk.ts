import { createEnvelopeSchema } from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

import { workshopNormalizedLabelSchema } from '@daoyuan/domain/dymod/content-text';
import {
  WORKSHOP_PUBLICATION_HTTP_SCHEMA_VERSION,
  workshopPublicationOperationSchema,
  workshopPublicationOperationsCursorSchema,
} from '@daoyuan/publication/domain/browser-transport';
import { releasePublicationIdSchema } from '@daoyuan/publication/domain/release-publication';
import { workshopPublisherReferenceSchemaV1 } from '@daoyuan/workshop-governance/identity/domain';

import { reviewSubmissionIdSchema } from './contracts';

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

export type ReviewPublicationApprovalV1 = z.infer<typeof reviewPublicationApprovalSchemaV1>;
export type ReviewPublicationTaskV1 = z.infer<typeof reviewPublicationTaskSchemaV1>;
export type ReviewPublicationTasksV1 = z.infer<typeof reviewPublicationTasksSchemaV1>;
