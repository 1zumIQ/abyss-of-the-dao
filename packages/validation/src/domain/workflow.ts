import { createSingleVersionEnvelopeCodec } from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

import { validationRunIdSchema } from './contracts';

export const VALIDATION_WORKFLOW_STEP_MAX_RETRIES = 2;

const ValidationExecutionWorkflowSchemaVersion = 1 as const;
export const validationWorkflowRunIdSchema = z.string()
  .min(1)
  .max(512)
  .refine((value) => value === value.trim(), 'Workflow run ID must be canonical');

const validationExecutionWorkflowInputDataSchemaV1 = z.strictObject({
  validationRunId: validationRunIdSchema,
});

export const validationExecutionWorkflowInputCodec =
  createSingleVersionEnvelopeCodec({
    schemaVersion: ValidationExecutionWorkflowSchemaVersion,
    dataSchema: validationExecutionWorkflowInputDataSchemaV1,
  });

const validationExecutionWorkflowResultDataSchemaV1 = z.strictObject({
  validationRunId: validationRunIdSchema,
  status: z.enum(['completed', 'failed']),
});

export const validationExecutionWorkflowResultCodec =
  createSingleVersionEnvelopeCodec({
    schemaVersion: ValidationExecutionWorkflowSchemaVersion,
    dataSchema: validationExecutionWorkflowResultDataSchemaV1,
  });
export type ValidationExecutionWorkflowResultEnvelopeV1 = z.infer<
  typeof validationExecutionWorkflowResultCodec.currentSchema
>;
