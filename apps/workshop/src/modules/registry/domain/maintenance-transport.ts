import {
  createEnvelopeSchema,
  createVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

import {
  workshopMaintenanceExecutionEnvironmentSchema,
} from '@/platform/maintenance';

const registryMaintenanceInitialDrainFields = {
  succeededCount: z.number().int().min(0).max(4),
  recoveredCount: z.number().int().min(0).max(4),
} as const;

function validateDrainAccounting(
  value: Readonly<{ succeededCount: number; recoveredCount: number }>,
  context: z.RefinementCtx,
): void {
  if (value.recoveredCount > value.succeededCount) {
    context.addIssue({
      code: 'custom',
      path: ['recoveredCount'],
      message: 'Recovered Registry drains cannot exceed successful drains',
    });
  }
}

const registryMaintenanceInitialDrainSchemaV2 = z.strictObject({
  ...registryMaintenanceInitialDrainFields,
  hasMore: z.boolean(),
}).superRefine((value, context) => {
  validateDrainAccounting(value, context);
  if (value.hasMore && value.succeededCount !== 4) {
    context.addIssue({
      code: 'custom',
      path: ['hasMore'],
      message: 'Registry backlog is reported only after the bounded drain is full',
    });
  }
});

const registryMaintenanceActionSchemaV2 = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('none'),
    reason: z.enum(['current', 'descriptor_fresh', 'backlog_remaining']),
  }),
  z.strictObject({
    kind: z.enum(['card_manifests_changed', 'snapshot_renewal']),
    requestId: z.uuidv7(),
    generation: z.string().regex(/^[1-9]\d*$/u),
    recovery: z.enum(['committed', 'recovered']),
  }),
]);

export const workshopRegistryMaintenanceExecutionSchemaV2 = z.strictObject({
  initialDrain: registryMaintenanceInitialDrainSchemaV2,
  action: registryMaintenanceActionSchemaV2,
});

export const workshopRegistryMaintenanceSummarySchemaV2 = createEnvelopeSchema(
  2,
  z.object({
    environment: workshopMaintenanceExecutionEnvironmentSchema,
    local: workshopRegistryMaintenanceExecutionSchemaV2,
    relayedPreview: workshopRegistryMaintenanceExecutionSchemaV2.nullable(),
  }),
);

export const workshopRegistryMaintenanceSummaryCodec = createVersionedEnvelopeCodec({
  schemaVersion: 2,
  dataSchema: workshopRegistryMaintenanceSummarySchemaV2.shape.data,
  persistedSchema: workshopRegistryMaintenanceSummarySchemaV2,
  migrate: (persisted) => persisted.data,
});

export type WorkshopRegistryMaintenanceExecution = z.infer<
  typeof workshopRegistryMaintenanceExecutionSchemaV2
>;
