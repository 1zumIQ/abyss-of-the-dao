import { createEnvelopeSchema } from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

import {
  WorkshopValidationProtocolSchemaVersion,
  validationRunIdSchema,
} from './contracts';

export const restartWorkshopValidationCommandSchemaV1 = createEnvelopeSchema(
  WorkshopValidationProtocolSchemaVersion,
  z.strictObject({
    validationRunId: validationRunIdSchema,
    clientRequestId: z.uuidv7(),
  }),
);

export const workshopValidationRestartActionSchemaV1 = z.enum([
  'successor_created',
  'successor_redispatched',
]);

export const workshopValidationRestartDataSchemaV1 = z.strictObject({
  sourceValidationRunId: validationRunIdSchema,
  validationRunId: validationRunIdSchema,
  action: workshopValidationRestartActionSchemaV1,
});

export const workshopValidationRestartResponseSchemaV1 = createEnvelopeSchema(
  WorkshopValidationProtocolSchemaVersion,
  workshopValidationRestartDataSchemaV1,
);

export const workshopValidationRestartMutationSchemaV1 = z.strictObject({
  value: workshopValidationRestartDataSchemaV1,
  changed: z.boolean(),
});

export type RestartWorkshopValidationInputV1 = z.infer<
  typeof restartWorkshopValidationCommandSchemaV1
>['data'];
export type WorkshopValidationRestartDataV1 = z.infer<
  typeof workshopValidationRestartDataSchemaV1
>;
