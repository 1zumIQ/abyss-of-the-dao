import {
  createEnvelopeSchema,
  createVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

import { validationRunIdSchema } from './contracts';

export const ValidationExecutionWorkflowSchemaVersion = 1 as const;
export const validationWorkflowRunIdSchema = z.string()
  .min(1)
  .max(512)
  .refine((value) => value === value.trim(), 'Workflow run ID must be canonical');

const validationExecutionWorkflowInputDataSchemaV1 = z.strictObject({
  validationRunId: validationRunIdSchema,
});

export const validationExecutionWorkflowInputSchemaV1 = createEnvelopeSchema(
  ValidationExecutionWorkflowSchemaVersion,
  validationExecutionWorkflowInputDataSchemaV1,
);

export const validationExecutionWorkflowInputCodec =
  createVersionedEnvelopeCodec({
    schemaVersion: ValidationExecutionWorkflowSchemaVersion,
    dataSchema: validationExecutionWorkflowInputDataSchemaV1,
    persistedSchema: validationExecutionWorkflowInputSchemaV1,
    migrate: (persisted) => persisted.data,
  });

const validationExecutionWorkflowResultDataSchemaV1 = z.strictObject({
  validationRunId: validationRunIdSchema,
  status: z.enum(['completed', 'failed']),
});

export const validationExecutionWorkflowResultSchemaV1 = createEnvelopeSchema(
  ValidationExecutionWorkflowSchemaVersion,
  validationExecutionWorkflowResultDataSchemaV1,
);

export const validationExecutionWorkflowResultCodec =
  createVersionedEnvelopeCodec({
    schemaVersion: ValidationExecutionWorkflowSchemaVersion,
    dataSchema: validationExecutionWorkflowResultDataSchemaV1,
    persistedSchema: validationExecutionWorkflowResultSchemaV1,
    migrate: (persisted) => persisted.data,
  });

export type ValidationExecutionWorkflowInputEnvelopeV1 = z.infer<
  typeof validationExecutionWorkflowInputSchemaV1
>;
export type ValidationExecutionWorkflowResultEnvelopeV1 = z.infer<
  typeof validationExecutionWorkflowResultSchemaV1
>;
