import { createSingleVersionEnvelopeCodec } from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

import { packageIdSchemaV1, packageTitleSchema } from '@daoyuan/domain/mod-content/primitives';
import { workshopPublisherReferenceSchemaV1 } from '@daoyuan/workshop-governance/identity/domain';

export const WorkshopCleanupAdministrationSchemaVersion = 1 as const;
const WorkshopCleanupIssueViewSchemaVersion = 2 as const;
const WorkshopCleanupAdministrationAuditSchemaVersion = 1 as const;

export const WORKSHOP_UPLOAD_EXPIRY_REPROCESS_EVENT_TYPE =
  'workshop.upload_expiry_reprocess_requested' as const;
export const WORKSHOP_PRIVATE_OBJECT_GC_REPROCESS_EVENT_TYPE =
  'workshop.private_object_gc_reprocess_requested' as const;
export const WORKSHOP_PUBLICATION_CLEANUP_REPROCESS_EVENT_TYPE =
  'workshop.publication_cleanup_reprocess_requested' as const;
export const WORKSHOP_SCRIPT_REVIEW_REPORT_CLEANUP_REPROCESS_EVENT_TYPE =
  'workshop.script_review_report_cleanup_reprocess_requested' as const;

const instantSchema = z.iso.datetime({ offset: true });
const resourceLabelSchema = z.string().min(1).max(256);
const safeFailureSummarySchema = z.string().min(1).max(512).nullable();
const resourceIdSchema = z.uuidv7();

const cleanupProgressShape = {
  state: z.string().min(1).max(64),
  plannedAt: instantSchema,
  overdueMilliseconds: z.number().int().nonnegative().safe(),
  scheduling: z.boolean(),
} as const;

/** The work a cleanup item belongs to, named by its latest release; untitled before the first. */
const cleanupWorkSchema = z.object({
  packageRecordId: resourceIdSchema,
  packageId: packageIdSchemaV1,
  title: packageTitleSchema.nullable(),
});

/**
 * A stalled cleanup item as the cleanup page lists it: the work and the account it belongs to,
 * each null when it has none or it is gone, and its progress. The page names the kind of item by
 * its lane, in the viewer's language.
 */
const cleanupIssueShape = {
  work: cleanupWorkSchema.nullable(),
  publisher: workshopPublisherReferenceSchemaV1.nullable(),
  ...cleanupProgressShape,
} as const;

/**
 * The shipped item shape a reprocess reply carries back, with an English title and raw labels.
 * Reprocess replies are a mutation contract, so it stays as shipped while the lists change.
 */
const cleanupReprocessViewShape = {
  title: resourceLabelSchema,
  packageLabel: resourceLabelSchema.nullable(),
  publisherLabel: resourceLabelSchema.nullable(),
  ...cleanupProgressShape,
} as const;

const cleanupFailureShape = {
  latestFailureAt: instantSchema.nullable(),
  failureSummary: safeFailureSummarySchema,
} as const;

const workshopUploadCleanupCursorSchemaV1 = z.object({
  plannedAt: instantSchema,
  uploadIntentId: resourceIdSchema,
});

const workshopPrivateObjectCleanupCursorSchemaV1 = z.object({
  plannedAt: instantSchema,
  privateObjectId: resourceIdSchema,
});

const workshopPublicationCleanupCursorSchemaV1 = z.object({
  plannedAt: instantSchema,
  cleanupBatchId: resourceIdSchema,
});

const workshopScriptReviewReportCleanupCursorSchemaV1 = z.object({
  plannedAt: instantSchema,
  packageRecordId: resourceIdSchema,
});

export const listWorkshopUploadCleanupQuerySchemaV1 = z.object({
  cursor: workshopUploadCleanupCursorSchemaV1.nullable().default(null),
  limit: z.number().int().min(1).max(50).default(30),
});

export const listWorkshopPrivateObjectCleanupQuerySchemaV1 = z.object({
  cursor: workshopPrivateObjectCleanupCursorSchemaV1.nullable().default(null),
  limit: z.number().int().min(1).max(50).default(30),
});

export const listWorkshopPublicationCleanupQuerySchemaV1 = z.object({
  cursor: workshopPublicationCleanupCursorSchemaV1.nullable().default(null),
  limit: z.number().int().min(1).max(50).default(30),
});

export const listWorkshopScriptReviewReportCleanupQuerySchemaV1 = z.object({
  cursor: workshopScriptReviewReportCleanupCursorSchemaV1.nullable().default(null),
  limit: z.number().int().min(1).max(50).default(30),
});

export const workshopUploadCleanupItemSchemaV1 = z.object({
  uploadIntentId: resourceIdSchema,
  ...cleanupIssueShape,
});

export const workshopPrivateObjectCleanupItemSchemaV2 = z.object({
  privateObjectId: resourceIdSchema,
  ...cleanupIssueShape,
  state: z.enum(['planned', 'active', 'pending_delete', 'deleted']),
  ...cleanupFailureShape,
});

export const workshopPublicationCleanupItemSchemaV2 = z.object({
  cleanupBatchId: resourceIdSchema,
  ...cleanupIssueShape,
  ...cleanupFailureShape,
});

/**
 * The Script Review report objects an unpublished package's deletion left
 * behind. The package and its publisher are gone, so both stay null.
 */
export const workshopScriptReviewReportCleanupItemSchemaV2 = z.object({
  packageRecordId: resourceIdSchema,
  ...cleanupIssueShape,
  state: z.enum(['pending', 'deleted', 'blocked']),
  ...cleanupFailureShape,
  pendingReportCount: z.number().int().positive().safe(),
});

export const workshopUploadCleanupReadModelSchemaV1 = z.object({
  items: z.array(workshopUploadCleanupItemSchemaV1),
  nextCursor: workshopUploadCleanupCursorSchemaV1.nullable(),
});

export const workshopPrivateObjectCleanupReadModelSchemaV2 = z.object({
  items: z.array(workshopPrivateObjectCleanupItemSchemaV2),
  nextCursor: workshopPrivateObjectCleanupCursorSchemaV1.nullable(),
});

export const workshopPublicationCleanupReadModelSchemaV2 = z.object({
  items: z.array(workshopPublicationCleanupItemSchemaV2),
  nextCursor: workshopPublicationCleanupCursorSchemaV1.nullable(),
});

export const workshopScriptReviewReportCleanupReadModelSchemaV2 = z.object({
  items: z.array(workshopScriptReviewReportCleanupItemSchemaV2),
  nextCursor: workshopScriptReviewReportCleanupCursorSchemaV1.nullable(),
});

export const workshopUploadCleanupListResponseCodec = createSingleVersionEnvelopeCodec({
  schemaVersion: WorkshopCleanupAdministrationSchemaVersion,
  dataSchema: workshopUploadCleanupReadModelSchemaV1,
});
export const workshopPrivateObjectCleanupListResponseCodec = createSingleVersionEnvelopeCodec({
  schemaVersion: WorkshopCleanupIssueViewSchemaVersion,
  dataSchema: workshopPrivateObjectCleanupReadModelSchemaV2,
});
export const workshopPublicationCleanupListResponseCodec = createSingleVersionEnvelopeCodec({
  schemaVersion: WorkshopCleanupIssueViewSchemaVersion,
  dataSchema: workshopPublicationCleanupReadModelSchemaV2,
});
export const workshopScriptReviewReportCleanupListResponseCodec = createSingleVersionEnvelopeCodec({
  schemaVersion: WorkshopCleanupIssueViewSchemaVersion,
  dataSchema: workshopScriptReviewReportCleanupReadModelSchemaV2,
});

const workshopUploadCleanupReprocessViewSchemaV1 = z.object({
  uploadIntentId: resourceIdSchema,
  ...cleanupReprocessViewShape,
});

const workshopPrivateObjectCleanupReprocessViewSchemaV2 = z.object({
  privateObjectId: resourceIdSchema,
  ...cleanupReprocessViewShape,
  state: z.enum(['planned', 'active', 'pending_delete', 'deleted']),
  ...cleanupFailureShape,
});

const workshopPublicationCleanupReprocessViewSchemaV2 = z.object({
  cleanupBatchId: resourceIdSchema,
  ...cleanupReprocessViewShape,
  ...cleanupFailureShape,
});

const workshopScriptReviewReportCleanupReprocessViewSchemaV2 = z.object({
  packageRecordId: resourceIdSchema,
  ...cleanupReprocessViewShape,
  state: z.enum(['pending', 'deleted', 'blocked']),
  ...cleanupFailureShape,
  pendingReportCount: z.number().int().positive().safe(),
});

const cleanupReprocessCommandDataSchemaV1 = z.object({
  clientRequestId: z.uuidv7(),
});

export const cleanupReprocessCommandCodec = createSingleVersionEnvelopeCodec({
  schemaVersion: WorkshopCleanupAdministrationSchemaVersion,
  dataSchema: cleanupReprocessCommandDataSchemaV1,
});
export const cleanupReprocessCommandSchemaV1 = cleanupReprocessCommandCodec.currentSchema;

export const workshopCleanupReprocessResultSchema = z.enum([
  'completed',
  'already_scheduled',
  'reprocessing_scheduled',
]);

export const workshopUploadCleanupReprocessDataSchemaV1 = z.object({
  result: workshopCleanupReprocessResultSchema,
  view: workshopUploadCleanupReprocessViewSchemaV1.nullable(),
});

export const workshopPrivateObjectCleanupReprocessDataSchemaV2 = z.object({
  result: workshopCleanupReprocessResultSchema,
  view: workshopPrivateObjectCleanupReprocessViewSchemaV2.nullable(),
});

export const workshopPublicationCleanupReprocessDataSchemaV2 = z.object({
  result: workshopCleanupReprocessResultSchema,
  view: workshopPublicationCleanupReprocessViewSchemaV2.nullable(),
});

export const workshopScriptReviewReportCleanupReprocessDataSchemaV2 = z.object({
  result: workshopCleanupReprocessResultSchema,
  view: workshopScriptReviewReportCleanupReprocessViewSchemaV2.nullable(),
});

export const workshopUploadCleanupReprocessResponseCodec = createSingleVersionEnvelopeCodec({
  schemaVersion: WorkshopCleanupAdministrationSchemaVersion,
  dataSchema: workshopUploadCleanupReprocessDataSchemaV1,
});
export const workshopPrivateObjectCleanupReprocessResponseCodec = createSingleVersionEnvelopeCodec({
  schemaVersion: WorkshopCleanupIssueViewSchemaVersion,
  dataSchema: workshopPrivateObjectCleanupReprocessDataSchemaV2,
});
export const workshopPublicationCleanupReprocessResponseCodec = createSingleVersionEnvelopeCodec({
  schemaVersion: WorkshopCleanupIssueViewSchemaVersion,
  dataSchema: workshopPublicationCleanupReprocessDataSchemaV2,
});
export const workshopScriptReviewReportCleanupReprocessResponseCodec = createSingleVersionEnvelopeCodec({
  schemaVersion: WorkshopCleanupIssueViewSchemaVersion,
  dataSchema: workshopScriptReviewReportCleanupReprocessDataSchemaV2,
});

const uploadExpiryReprocessAuditDataSchemaV1 = z.object({
  clientRequestId: z.uuidv7(),
  uploadIntentId: z.uuidv7(),
  outboxId: z.uuidv7(),
});

const privateObjectGcReprocessAuditDataSchemaV1 = z.object({
  clientRequestId: z.uuidv7(),
  privateObjectId: z.uuidv7(),
  outboxId: z.uuidv7(),
});

const publicationCleanupReprocessAuditDataSchemaV1 = z.object({
  clientRequestId: z.uuidv7(),
  cleanupBatchId: z.uuidv7(),
  outboxId: z.uuidv7(),
});

const scriptReviewReportCleanupReprocessAuditDataSchemaV1 = z.object({
  clientRequestId: z.uuidv7(),
  packageRecordId: z.uuidv7(),
  outboxId: z.uuidv7(),
});

export const uploadExpiryReprocessAuditCodec = createSingleVersionEnvelopeCodec({
  schemaVersion: WorkshopCleanupAdministrationAuditSchemaVersion,
  dataSchema: uploadExpiryReprocessAuditDataSchemaV1,
});
export const privateObjectGcReprocessAuditCodec = createSingleVersionEnvelopeCodec({
  schemaVersion: WorkshopCleanupAdministrationAuditSchemaVersion,
  dataSchema: privateObjectGcReprocessAuditDataSchemaV1,
});
export const publicationCleanupReprocessAuditCodec = createSingleVersionEnvelopeCodec({
  schemaVersion: WorkshopCleanupAdministrationAuditSchemaVersion,
  dataSchema: publicationCleanupReprocessAuditDataSchemaV1,
});
export const scriptReviewReportCleanupReprocessAuditCodec = createSingleVersionEnvelopeCodec({
  schemaVersion: WorkshopCleanupAdministrationAuditSchemaVersion,
  dataSchema: scriptReviewReportCleanupReprocessAuditDataSchemaV1,
});

export const workshopCleanupAdministrationErrorCodeSchema = z.enum([
  'CLEANUP_RESOURCE_NOT_FOUND',
  'CLEANUP_STATE_CONFLICT',
  'MUTATION_ID_CONFLICT',
  'CLEANUP_DATA_INTEGRITY_FAILED',
]);

export type WorkshopCleanupAdministrationErrorCode = z.infer<
  typeof workshopCleanupAdministrationErrorCodeSchema
>;

export class WorkshopCleanupAdministrationError extends Error {
  constructor(
    readonly code: WorkshopCleanupAdministrationErrorCode,
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = 'WorkshopCleanupAdministrationError';
  }
}

export type ListWorkshopUploadCleanupQueryV1 = z.infer<
  typeof listWorkshopUploadCleanupQuerySchemaV1
>;
export type WorkshopUploadCleanupCursorV1 = z.infer<
  typeof workshopUploadCleanupCursorSchemaV1
>;
export type ListWorkshopPrivateObjectCleanupQueryV1 = z.infer<
  typeof listWorkshopPrivateObjectCleanupQuerySchemaV1
>;
export type WorkshopPrivateObjectCleanupCursorV1 = z.infer<
  typeof workshopPrivateObjectCleanupCursorSchemaV1
>;
export type ListWorkshopPublicationCleanupQueryV1 = z.infer<
  typeof listWorkshopPublicationCleanupQuerySchemaV1
>;
export type WorkshopPublicationCleanupCursorV1 = z.infer<
  typeof workshopPublicationCleanupCursorSchemaV1
>;
export type ListWorkshopScriptReviewReportCleanupQueryV1 = z.infer<
  typeof listWorkshopScriptReviewReportCleanupQuerySchemaV1
>;
export type WorkshopScriptReviewReportCleanupCursorV1 = z.infer<
  typeof workshopScriptReviewReportCleanupCursorSchemaV1
>;
export type WorkshopUploadCleanupItemV1 = z.infer<
  typeof workshopUploadCleanupItemSchemaV1
>;
export type WorkshopPrivateObjectCleanupItemV2 = z.infer<
  typeof workshopPrivateObjectCleanupItemSchemaV2
>;
export type WorkshopPublicationCleanupItemV2 = z.infer<
  typeof workshopPublicationCleanupItemSchemaV2
>;
export type WorkshopScriptReviewReportCleanupItemV2 = z.infer<
  typeof workshopScriptReviewReportCleanupItemSchemaV2
>;
export type WorkshopUploadCleanupReprocessViewV1 = z.infer<
  typeof workshopUploadCleanupReprocessViewSchemaV1
>;
export type WorkshopPrivateObjectCleanupReprocessViewV2 = z.infer<
  typeof workshopPrivateObjectCleanupReprocessViewSchemaV2
>;
export type WorkshopPublicationCleanupReprocessViewV2 = z.infer<
  typeof workshopPublicationCleanupReprocessViewSchemaV2
>;
export type WorkshopScriptReviewReportCleanupReprocessViewV2 = z.infer<
  typeof workshopScriptReviewReportCleanupReprocessViewSchemaV2
>;
export type WorkshopUploadCleanupReadModelV1 = z.infer<
  typeof workshopUploadCleanupReadModelSchemaV1
>;
export type WorkshopPrivateObjectCleanupReadModelV2 = z.infer<
  typeof workshopPrivateObjectCleanupReadModelSchemaV2
>;
export type WorkshopPublicationCleanupReadModelV2 = z.infer<
  typeof workshopPublicationCleanupReadModelSchemaV2
>;
export type WorkshopScriptReviewReportCleanupReadModelV2 = z.infer<
  typeof workshopScriptReviewReportCleanupReadModelSchemaV2
>;
export type CleanupReprocessCommandV1 = z.infer<
  typeof cleanupReprocessCommandSchemaV1
>;
export type WorkshopUploadCleanupReprocessDataV1 = z.infer<
  typeof workshopUploadCleanupReprocessDataSchemaV1
>;
export type WorkshopPrivateObjectCleanupReprocessDataV2 = z.infer<
  typeof workshopPrivateObjectCleanupReprocessDataSchemaV2
>;
export type WorkshopPublicationCleanupReprocessDataV2 = z.infer<
  typeof workshopPublicationCleanupReprocessDataSchemaV2
>;
export type WorkshopScriptReviewReportCleanupReprocessDataV2 = z.infer<
  typeof workshopScriptReviewReportCleanupReprocessDataSchemaV2
>;
