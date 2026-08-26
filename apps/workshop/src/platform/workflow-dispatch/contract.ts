import 'server-only';

import {
  createEnvelopeSchema,
  createVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

import { publicationWorkflowRunIdSchema } from '@/modules/publication/domain';

export const WorkshopWorkflowDispatchFailureSchemaVersion = 1 as const;

export const workshopWorkflowDispatchFailureCodeSchema = z.enum([
  'development_publication_unsupported',
  'provider_temporarily_unavailable',
  'provider_contract_invalid',
]);

export const workshopWorkflowDispatchFailureClassificationSchema = z.enum([
  'terminal_environment',
  'transient_provider',
  'terminal_contract',
]);

export const workshopWorkflowDispatchFailureDataSchemaV1 = z.strictObject({
  code: workshopWorkflowDispatchFailureCodeSchema,
  classification: workshopWorkflowDispatchFailureClassificationSchema,
  retryable: z.boolean(),
});

export const workshopWorkflowDispatchFailureEnvelopeSchemaV1 = createEnvelopeSchema(
  WorkshopWorkflowDispatchFailureSchemaVersion,
  workshopWorkflowDispatchFailureDataSchemaV1,
);

export const workshopWorkflowDispatchFailureCodec = createVersionedEnvelopeCodec({
  schemaVersion: WorkshopWorkflowDispatchFailureSchemaVersion,
  dataSchema: workshopWorkflowDispatchFailureDataSchemaV1,
  persistedSchema: workshopWorkflowDispatchFailureEnvelopeSchemaV1,
  migrate: (persisted) => persisted.data,
});

export type WorkshopWorkflowDispatchFailure = z.infer<
  typeof workshopWorkflowDispatchFailureDataSchemaV1
>;

export type WorkshopWorkflowDispatchWork =
  | Readonly<{
      kind: 'validation';
      validationRunId: string;
      dispatchId: string;
    }>
  | Readonly<{
      kind: 'publication';
      releasePublicationId: string;
      attemptId: string;
    }>;

export const workshopWorkflowDispatchProviderResultSchema = z.strictObject({
  workflowRunId: publicationWorkflowRunIdSchema,
});

export interface WorkshopWorkflowDispatchProvider {
  start(work: WorkshopWorkflowDispatchWork): Promise<unknown>;
}
