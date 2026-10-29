import 'server-only';

import { createSingleVersionEnvelopeCodec } from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

import { workflowRunIdSchema } from '@daoyuan/schema/text';

const WorkshopWorkflowDispatchFailureSchemaVersion = 1 as const;

const workshopWorkflowDispatchFailureCodeSchema = z.enum([
  'development_publication_unsupported',
  'provider_temporarily_unavailable',
  'provider_contract_invalid',
]);

const workshopWorkflowDispatchFailureClassificationSchema = z.enum([
  'terminal_environment',
  'transient_provider',
  'terminal_contract',
]);

export const workshopWorkflowDispatchFailureDataSchemaV1 = z.strictObject({
  code: workshopWorkflowDispatchFailureCodeSchema,
  classification: workshopWorkflowDispatchFailureClassificationSchema,
  retryable: z.boolean(),
});

export const workshopWorkflowDispatchFailureCodec = createSingleVersionEnvelopeCodec({
  schemaVersion: WorkshopWorkflowDispatchFailureSchemaVersion,
  dataSchema: workshopWorkflowDispatchFailureDataSchemaV1,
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
    }>
  | Readonly<{
      kind: 'script_review';
      submissionId: string;
      attemptId: string;
    }>;

export const workshopWorkflowDispatchProviderResultSchema = z.strictObject({
  workflowRunId: workflowRunIdSchema,
});

export interface WorkshopWorkflowDispatchProvider {
  start(work: WorkshopWorkflowDispatchWork): Promise<unknown>;
}
