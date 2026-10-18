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

const registryMaintenanceInitialDrainSchemaV1 = z.strictObject(
  registryMaintenanceInitialDrainFields,
).superRefine(validateDrainAccounting);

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

const registryMaintenanceActionSchemaV1 = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('none'),
    reason: z.enum(['current', 'descriptor_fresh']),
  }),
  z.strictObject({
    kind: z.enum(['card_manifests_changed', 'snapshot_renewal']),
    requestId: z.uuidv7(),
    generation: z.string().regex(/^[1-9]\d*$/u),
    recovery: z.enum(['committed', 'recovered']),
  }),
]);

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

export const workshopRegistryMaintenanceExecutionSchemaV1 = z.strictObject({
  initialDrain: registryMaintenanceInitialDrainSchemaV1,
  action: registryMaintenanceActionSchemaV1,
});

export const workshopRegistryMaintenanceExecutionSchemaV2 = z.strictObject({
  initialDrain: registryMaintenanceInitialDrainSchemaV2,
  action: registryMaintenanceActionSchemaV2,
});

export const workshopRegistryMaintenanceSummarySchemaV1 = createEnvelopeSchema(
  1,
  z.object({
    environment: workshopMaintenanceExecutionEnvironmentSchema,
    local: workshopRegistryMaintenanceExecutionSchemaV1,
    relayedPreview: workshopRegistryMaintenanceExecutionSchemaV1.nullable(),
  }),
);

export const workshopRegistryMaintenanceSummarySchemaV2 = createEnvelopeSchema(
  2,
  z.object({
    environment: workshopMaintenanceExecutionEnvironmentSchema,
    local: workshopRegistryMaintenanceExecutionSchemaV2,
    relayedPreview: workshopRegistryMaintenanceExecutionSchemaV2.nullable(),
  }),
);

function migrateExecutionV1(
  execution: z.infer<typeof workshopRegistryMaintenanceExecutionSchemaV1>,
): z.infer<typeof workshopRegistryMaintenanceExecutionSchemaV2> {
  return {
    ...execution,
    initialDrain: {
      ...execution.initialDrain,
      // A successful historical writer normally stopped before four. Treat an
      // exact-limit V1 payload conservatively because it could not express the
      // queue observation added in V2.
      hasMore: execution.initialDrain.succeededCount === 4,
    },
  };
}

export const workshopRegistryMaintenanceSummaryCodec = createVersionedEnvelopeCodec({
  schemaVersion: 2,
  dataSchema: workshopRegistryMaintenanceSummarySchemaV2.shape.data,
  persistedSchema: z.union([
    workshopRegistryMaintenanceSummarySchemaV2,
    workshopRegistryMaintenanceSummarySchemaV1,
  ]),
  migrate: (persisted) => persisted.schemaVersion === 2
    ? persisted.data
    : {
        environment: persisted.data.environment,
        local: migrateExecutionV1(persisted.data.local),
        relayedPreview: persisted.data.relayedPreview === null
          ? null
          : migrateExecutionV1(persisted.data.relayedPreview),
      },
});

export type WorkshopRegistryMaintenanceExecution = z.infer<
  typeof workshopRegistryMaintenanceExecutionSchemaV2
>;
