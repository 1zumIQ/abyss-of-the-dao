import {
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

const registryMaintenanceInitialDrainSchemaV1 = z.strictObject({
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

const registryMaintenanceActionSchemaV1 = z.discriminatedUnion('kind', [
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

export const workshopRegistryMaintenanceExecutionSchemaV1 = z.strictObject({
  initialDrain: registryMaintenanceInitialDrainSchemaV1,
  action: registryMaintenanceActionSchemaV1,
});

const workshopRegistryMaintenanceSummaryDataSchemaV1 = z.strictObject({
  environment: workshopMaintenanceExecutionEnvironmentSchema,
  local: workshopRegistryMaintenanceExecutionSchemaV1,
  relayedPreview: workshopRegistryMaintenanceExecutionSchemaV1.nullable(),
});

export const workshopRegistryMaintenanceSummarySchemaV1 = z.strictObject({
  schemaVersion: z.literal(1),
  data: workshopRegistryMaintenanceSummaryDataSchemaV1,
});

export const workshopRegistryMaintenanceSummaryCodec = createVersionedEnvelopeCodec({
  schemaVersion: 1,
  dataSchema: workshopRegistryMaintenanceSummaryDataSchemaV1,
  persistedSchema: workshopRegistryMaintenanceSummarySchemaV1,
  migrate: persisted => persisted.data,
});

export type WorkshopRegistryMaintenanceExecution = z.infer<
  typeof workshopRegistryMaintenanceExecutionSchemaV1
>;
