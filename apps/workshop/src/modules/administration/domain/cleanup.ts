import {
  createEnvelopeSchema,
  createVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

export const WorkshopCleanupAdministrationSchemaVersion = 1 as const;
export const WorkshopCleanupAdministrationAuditSchemaVersion = 1 as const;

export const WORKSHOP_UPLOAD_EXPIRY_REPROCESS_EVENT_TYPE =
  'workshop.upload_expiry_reprocess_requested' as const;
export const WORKSHOP_PRIVATE_OBJECT_GC_REPROCESS_EVENT_TYPE =
  'workshop.private_object_gc_reprocess_requested' as const;
export const WORKSHOP_PUBLICATION_CLEANUP_REPROCESS_EVENT_TYPE =
  'workshop.publication_cleanup_reprocess_requested' as const;

const instantSchema = z.iso.datetime({ offset: true });
const resourceLabelSchema = z.string().min(1).max(256);
const safeFailureSummarySchema = z.string().min(1).max(512).nullable();
const resourceIdSchema = z.uuidv7();

const cleanupAdministrationItemShape = {
  title: resourceLabelSchema,
  packageLabel: resourceLabelSchema.nullable(),
  publisherLabel: resourceLabelSchema.nullable(),
  state: z.string().min(1).max(64),
  plannedAt: instantSchema,
  overdueMilliseconds: z.number().int().nonnegative().safe(),
  scheduling: z.boolean(),
} as const;

const cleanupAttemptShape = {
  latestAttemptAt: instantSchema.nullable(),
  attemptCount: z.number().int().nonnegative().safe(),
  failureSummary: safeFailureSummarySchema,
} as const;

export const workshopUploadCleanupCursorSchemaV1 = z.object({
  plannedAt: instantSchema,
  uploadIntentId: resourceIdSchema,
});

export const workshopPrivateObjectCleanupCursorSchemaV1 = z.object({
  plannedAt: instantSchema,
  privateObjectId: resourceIdSchema,
});

export const workshopPublicationCleanupCursorSchemaV1 = z.object({
  plannedAt: instantSchema,
  cleanupBatchId: resourceIdSchema,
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

export const workshopUploadCleanupItemSchemaV1 = z.object({
  uploadIntentId: resourceIdSchema,
  ...cleanupAdministrationItemShape,
});

export const workshopPrivateObjectCleanupItemSchemaV1 = z.object({
  privateObjectId: resourceIdSchema,
  ...cleanupAdministrationItemShape,
  state: z.enum(['planned', 'active', 'pending_delete', 'deleted']),
  ...cleanupAttemptShape,
});

export const workshopPublicationCleanupItemSchemaV1 = z.object({
  cleanupBatchId: resourceIdSchema,
  ...cleanupAdministrationItemShape,
  ...cleanupAttemptShape,
});

export const workshopUploadCleanupReadModelSchemaV1 = z.object({
  items: z.array(workshopUploadCleanupItemSchemaV1),
  nextCursor: workshopUploadCleanupCursorSchemaV1.nullable(),
});

export const workshopPrivateObjectCleanupReadModelSchemaV1 = z.object({
  items: z.array(workshopPrivateObjectCleanupItemSchemaV1),
  nextCursor: workshopPrivateObjectCleanupCursorSchemaV1.nullable(),
});

export const workshopPublicationCleanupReadModelSchemaV1 = z.object({
  items: z.array(workshopPublicationCleanupItemSchemaV1),
  nextCursor: workshopPublicationCleanupCursorSchemaV1.nullable(),
});

function responseCodec<Data>(dataSchema: z.ZodType<Data>) {
  const persistedSchema = createEnvelopeSchema(
    WorkshopCleanupAdministrationSchemaVersion,
    dataSchema,
  );
  return createVersionedEnvelopeCodec({
    schemaVersion: WorkshopCleanupAdministrationSchemaVersion,
    dataSchema,
    persistedSchema,
    migrate: (persisted) => persisted.data,
  });
}

export const workshopUploadCleanupListResponseCodec = responseCodec(
  workshopUploadCleanupReadModelSchemaV1,
);
export const workshopPrivateObjectCleanupListResponseCodec = responseCodec(
  workshopPrivateObjectCleanupReadModelSchemaV1,
);
export const workshopPublicationCleanupListResponseCodec = responseCodec(
  workshopPublicationCleanupReadModelSchemaV1,
);

export const cleanupReprocessCommandDataSchemaV1 = z.object({
  clientRequestId: z.uuidv7(),
});

export const cleanupReprocessCommandSchemaV1 = createEnvelopeSchema(
  WorkshopCleanupAdministrationSchemaVersion,
  cleanupReprocessCommandDataSchemaV1,
);

export const cleanupReprocessCommandCodec = createVersionedEnvelopeCodec({
  schemaVersion: WorkshopCleanupAdministrationSchemaVersion,
  dataSchema: cleanupReprocessCommandDataSchemaV1,
  persistedSchema: cleanupReprocessCommandSchemaV1,
  migrate: (persisted) => persisted.data,
});

export const workshopCleanupReprocessResultSchema = z.enum([
  'completed',
  'already_scheduled',
  'reprocessing_scheduled',
]);

export const workshopUploadCleanupReprocessDataSchemaV1 = z.object({
  result: workshopCleanupReprocessResultSchema,
  view: workshopUploadCleanupItemSchemaV1.nullable(),
});

export const workshopPrivateObjectCleanupReprocessDataSchemaV1 = z.object({
  result: workshopCleanupReprocessResultSchema,
  view: workshopPrivateObjectCleanupItemSchemaV1.nullable(),
});

export const workshopPublicationCleanupReprocessDataSchemaV1 = z.object({
  result: workshopCleanupReprocessResultSchema,
  view: workshopPublicationCleanupItemSchemaV1.nullable(),
});

export const workshopUploadCleanupReprocessResponseCodec = responseCodec(
  workshopUploadCleanupReprocessDataSchemaV1,
);
export const workshopPrivateObjectCleanupReprocessResponseCodec = responseCodec(
  workshopPrivateObjectCleanupReprocessDataSchemaV1,
);
export const workshopPublicationCleanupReprocessResponseCodec = responseCodec(
  workshopPublicationCleanupReprocessDataSchemaV1,
);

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

function auditCodec<Data>(dataSchema: z.ZodType<Data>) {
  const persistedSchema = createEnvelopeSchema(
    WorkshopCleanupAdministrationAuditSchemaVersion,
    dataSchema,
  );
  return createVersionedEnvelopeCodec({
    schemaVersion: WorkshopCleanupAdministrationAuditSchemaVersion,
    dataSchema,
    persistedSchema,
    migrate: (persisted) => persisted.data,
  });
}

export const uploadExpiryReprocessAuditCodec = auditCodec(
  uploadExpiryReprocessAuditDataSchemaV1,
);
export const privateObjectGcReprocessAuditCodec = auditCodec(
  privateObjectGcReprocessAuditDataSchemaV1,
);
export const publicationCleanupReprocessAuditCodec = auditCodec(
  publicationCleanupReprocessAuditDataSchemaV1,
);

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
export type WorkshopUploadCleanupItemV1 = z.infer<
  typeof workshopUploadCleanupItemSchemaV1
>;
export type WorkshopPrivateObjectCleanupItemV1 = z.infer<
  typeof workshopPrivateObjectCleanupItemSchemaV1
>;
export type WorkshopPublicationCleanupItemV1 = z.infer<
  typeof workshopPublicationCleanupItemSchemaV1
>;
export type WorkshopUploadCleanupReadModelV1 = z.infer<
  typeof workshopUploadCleanupReadModelSchemaV1
>;
export type WorkshopPrivateObjectCleanupReadModelV1 = z.infer<
  typeof workshopPrivateObjectCleanupReadModelSchemaV1
>;
export type WorkshopPublicationCleanupReadModelV1 = z.infer<
  typeof workshopPublicationCleanupReadModelSchemaV1
>;
export type CleanupReprocessCommandV1 = z.infer<
  typeof cleanupReprocessCommandSchemaV1
>;
export type WorkshopUploadCleanupReprocessDataV1 = z.infer<
  typeof workshopUploadCleanupReprocessDataSchemaV1
>;
export type WorkshopPrivateObjectCleanupReprocessDataV1 = z.infer<
  typeof workshopPrivateObjectCleanupReprocessDataSchemaV1
>;
export type WorkshopPublicationCleanupReprocessDataV1 = z.infer<
  typeof workshopPublicationCleanupReprocessDataSchemaV1
>;
