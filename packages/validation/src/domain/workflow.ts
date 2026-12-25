import { createSingleVersionEnvelopeCodec } from '@daoyuan/schema/versioned-envelope';
import * as z from 'zod';

import { validationRunIdSchema } from './contracts';

const ValidationExecutionWorkflowSchemaVersion = 1 as const;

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
