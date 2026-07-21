import { createEnvelopeSchema } from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

import {
  workshopMaintenanceExecutionEnvironmentSchema as workshopMaintenanceEnvironmentSchema,
} from '../../_lib/contracts';

const registryMaintenanceInitialDrainSchemaV1 = z.strictObject({
  succeededCount: z.number().int().min(0).max(4),
  recoveredCount: z.number().int().min(0).max(4),
}).superRefine((value, context) => {
  if (value.recoveredCount > value.succeededCount) {
    context.addIssue({
      code: 'custom',
      path: ['recoveredCount'],
      message: 'Recovered Registry drains cannot exceed successful drains',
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

export const workshopRegistryMaintenanceExecutionSchemaV1 = z.strictObject({
  initialDrain: registryMaintenanceInitialDrainSchemaV1,
  action: registryMaintenanceActionSchemaV1,
});

export const workshopRegistryMaintenanceSummarySchemaV1 = createEnvelopeSchema(
  1,
  z.object({
    environment: workshopMaintenanceEnvironmentSchema,
    local: workshopRegistryMaintenanceExecutionSchemaV1,
    relayedPreview: workshopRegistryMaintenanceExecutionSchemaV1.nullable(),
  }),
);

export type WorkshopRegistryMaintenanceExecution = z.infer<
  typeof workshopRegistryMaintenanceExecutionSchemaV1
>;
