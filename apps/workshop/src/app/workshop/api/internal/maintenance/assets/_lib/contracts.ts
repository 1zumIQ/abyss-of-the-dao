import { createEnvelopeSchema } from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

import {
  workshopMaintenanceExecutionEnvironmentSchema as workshopMaintenanceEnvironmentSchema,
} from '@/platform/maintenance';

export const WORKSHOP_ASSET_MAINTENANCE_BATCH_SIZE = 4;
export const WORKSHOP_ASSET_MAINTENANCE_MAX_BATCHES = 4;

export { workshopMaintenanceEnvironmentSchema };

export const workshopAssetMaintenanceBatchSummarySchemaV1 = z.strictObject({
  batchesRun: z.number().int().min(1).max(WORKSHOP_ASSET_MAINTENANCE_MAX_BATCHES),
  claimedCount: z.number().int().min(0).max(
    WORKSHOP_ASSET_MAINTENANCE_BATCH_SIZE * WORKSHOP_ASSET_MAINTENANCE_MAX_BATCHES,
  ),
  completedCount: z.number().int().min(0).max(
    WORKSHOP_ASSET_MAINTENANCE_BATCH_SIZE * WORKSHOP_ASSET_MAINTENANCE_MAX_BATCHES,
  ),
  failedCount: z.number().int().min(0).max(
    WORKSHOP_ASSET_MAINTENANCE_BATCH_SIZE * WORKSHOP_ASSET_MAINTENANCE_MAX_BATCHES,
  ),
  hasMore: z.boolean(),
}).superRefine((value, context) => {
  if (value.completedCount + value.failedCount !== value.claimedCount) {
    context.addIssue({
      code: 'custom',
      message: 'Completed and failed maintenance counts must equal claimed count',
      path: ['claimedCount'],
    });
  }
});

export const workshopAssetMaintenanceExecutionSchemaV1 = z.strictObject({
  expiry: workshopAssetMaintenanceBatchSummarySchemaV1,
  garbageCollection: workshopAssetMaintenanceBatchSummarySchemaV1,
});

export const workshopAssetMaintenanceSummarySchemaV1 = createEnvelopeSchema(
  1,
  z.object({
    environment: workshopMaintenanceEnvironmentSchema,
    local: workshopAssetMaintenanceExecutionSchemaV1,
    relayedPreview: workshopAssetMaintenanceExecutionSchemaV1.nullable(),
  }),
);

export type WorkshopAssetMaintenanceBatchSummary = z.infer<
  typeof workshopAssetMaintenanceBatchSummarySchemaV1
>;
export type WorkshopAssetMaintenanceExecution = z.infer<
  typeof workshopAssetMaintenanceExecutionSchemaV1
>;
