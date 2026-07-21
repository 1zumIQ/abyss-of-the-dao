import { createEnvelopeSchema } from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

import {
  workshopMaintenanceExecutionEnvironmentSchema as workshopPublicationCleanupEnvironmentSchema,
} from '@/platform/maintenance';

export const WORKSHOP_PUBLICATION_CLEANUP_HTTP_SCHEMA_VERSION = 1 as const;
export const WORKSHOP_PUBLICATION_CLEANUP_BATCH_SIZE = 4;
export const WORKSHOP_PUBLICATION_CLEANUP_MAX_BATCHES = 4;

export { workshopPublicationCleanupEnvironmentSchema };

export const workshopPublicationCleanupBatchResultSchemaV1 = z.object({
  claimedCount: z.number().int().min(0).max(
    WORKSHOP_PUBLICATION_CLEANUP_BATCH_SIZE,
  ),
  completedCount: z.number().int().min(0).max(
    WORKSHOP_PUBLICATION_CLEANUP_BATCH_SIZE,
  ),
  failedCount: z.number().int().min(0).max(
    WORKSHOP_PUBLICATION_CLEANUP_BATCH_SIZE,
  ),
}).superRefine((batch, context) => {
  if (batch.completedCount + batch.failedCount !== batch.claimedCount) {
    context.addIssue({
      code: 'custom',
      path: ['claimedCount'],
      message: 'Completed and failed cleanup counts must equal claimed count',
    });
  }
});

export const workshopPublicationCleanupExecutionSchemaV1 = z.object({
  batchesRun: z.number().int().min(1).max(
    WORKSHOP_PUBLICATION_CLEANUP_MAX_BATCHES,
  ),
  claimedCount: z.number().int().min(0).max(
    WORKSHOP_PUBLICATION_CLEANUP_BATCH_SIZE
      * WORKSHOP_PUBLICATION_CLEANUP_MAX_BATCHES,
  ),
  completedCount: z.number().int().min(0).max(
    WORKSHOP_PUBLICATION_CLEANUP_BATCH_SIZE
      * WORKSHOP_PUBLICATION_CLEANUP_MAX_BATCHES,
  ),
  failedCount: z.number().int().min(0).max(
    WORKSHOP_PUBLICATION_CLEANUP_BATCH_SIZE
      * WORKSHOP_PUBLICATION_CLEANUP_MAX_BATCHES,
  ),
  hasMore: z.boolean(),
}).superRefine((summary, context) => {
  if (summary.completedCount + summary.failedCount !== summary.claimedCount) {
    context.addIssue({
      code: 'custom',
      path: ['claimedCount'],
      message: 'Completed and failed cleanup totals must equal claimed total',
    });
  }
});

export const workshopPublicationCleanupSummarySchemaV1 = createEnvelopeSchema(
  WORKSHOP_PUBLICATION_CLEANUP_HTTP_SCHEMA_VERSION,
  z.object({
    environment: workshopPublicationCleanupEnvironmentSchema,
    local: workshopPublicationCleanupExecutionSchemaV1,
    relayedPreview: workshopPublicationCleanupExecutionSchemaV1.nullable(),
  }),
);

export type WorkshopPublicationCleanupBatchResult = z.infer<
  typeof workshopPublicationCleanupBatchResultSchemaV1
>;
export type WorkshopPublicationCleanupExecution = z.infer<
  typeof workshopPublicationCleanupExecutionSchemaV1
>;
