import 'server-only';

import {
  createEnvelopeSchema,
  createVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

import {
  validationRunIdSchema,
  workshopValidationRestartActionSchemaV1,
} from '@/modules/validation/domain';
import {
  workshopWorkflowDispatchFailureEnvelopeSchemaV1,
} from '@/platform/workflow-dispatch';

export const WORKSHOP_VALIDATION_MANUAL_RESTART_EVENT_TYPE =
  'validation_manual_restart' as const;

const sha256Schema = z.string().regex(/^[0-9a-f]{64}$/u);

export const workshopValidationManualRestartAuditDataSchemaV1 = z.strictObject({
  sourceValidationRunId: validationRunIdSchema,
  predecessorValidationRunId: validationRunIdSchema,
  targetValidationRunId: validationRunIdSchema,
  action: workshopValidationRestartActionSchemaV1,
  previousStatus: z.enum(['queued', 'failed']),
  previousWorkflowRunId: z.string().min(1).max(512).nullable(),
  previousDispatchFailure: workshopWorkflowDispatchFailureEnvelopeSchemaV1
    .nullable(),
  previousDispatchFailureHash: sha256Schema.nullable(),
}).superRefine((value, context) => {
  if (
    (value.previousDispatchFailure === null)
      !== (value.previousDispatchFailureHash === null)
  ) {
    context.addIssue({
      code: 'custom',
      path: ['previousDispatchFailure'],
      message: 'Dispatch failure evidence must be complete',
    });
  }
  if (
    value.action === 'successor_redispatched'
    && value.predecessorValidationRunId !== value.targetValidationRunId
  ) {
    context.addIssue({
      code: 'custom',
      path: ['targetValidationRunId'],
      message: 'A redispatch must preserve the successor identity',
    });
  }
  if (
    value.action === 'successor_created'
    && value.predecessorValidationRunId === value.targetValidationRunId
  ) {
    context.addIssue({
      code: 'custom',
      path: ['targetValidationRunId'],
      message: 'A successor must have a new validation identity',
    });
  }
});

export const workshopValidationManualRestartAuditEnvelopeSchemaV1 =
  createEnvelopeSchema(1, workshopValidationManualRestartAuditDataSchemaV1);

export const workshopValidationManualRestartAuditCodec =
  createVersionedEnvelopeCodec({
    schemaVersion: 1,
    dataSchema: workshopValidationManualRestartAuditDataSchemaV1,
    persistedSchema: workshopValidationManualRestartAuditEnvelopeSchemaV1,
    migrate: (persisted) => persisted.data,
  });

export type WorkshopValidationManualRestartAuditDataV1 = z.infer<
  typeof workshopValidationManualRestartAuditDataSchemaV1
>;
