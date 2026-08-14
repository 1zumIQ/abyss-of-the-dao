import 'server-only';

import {
  createEnvelopeSchema,
  createVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

export const WorkshopWorkflowDispatchFailureSchemaVersion = 1 as const;

/**
 * Reconciliation values remain decodable because Preview may already contain
 * V1 failure envelopes written before automatic recovery was removed. New
 * writes use only provider_temporarily_unavailable and provider_contract_invalid.
 */
export const workshopWorkflowDispatchFailureCodeSchema = z.enum([
  'provider_temporarily_unavailable',
  'provider_status_unavailable',
  'provider_run_failed_before_claim',
  'provider_run_completed_before_claim',
  'provider_contract_invalid',
  'provider_configuration_invalid',
]);

export const workshopWorkflowDispatchFailureClassificationSchema = z.enum([
  'transient_provider',
  'provider_reconciliation',
  'terminal_configuration',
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
    }>
  | Readonly<{
      kind: 'publication';
      releasePublicationId: string;
      attemptId: string;
    }>;

export interface WorkshopWorkflowDispatchProvider {
  start(work: WorkshopWorkflowDispatchWork): Promise<Readonly<{
    workflowRunId: string;
  }>>;
}
