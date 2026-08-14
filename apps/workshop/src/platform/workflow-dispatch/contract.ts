import 'server-only';

import {
  createEnvelopeSchema,
  createVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

export const WorkshopWorkflowDispatchFailureSchemaVersion = 1 as const;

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

export type WorkshopWorkflowProviderStatus =
  | 'pending'
  | 'running'
  | 'completed'
  | 'failed'
  | 'cancelled'
  | 'unknown';

export interface WorkshopWorkflowDispatchProvider {
  start(work: WorkshopWorkflowDispatchWork): Promise<Readonly<{
    workflowRunId: string;
  }>>;
  readStatus(
    work: WorkshopWorkflowDispatchWork,
    workflowRunId: string,
  ): Promise<WorkshopWorkflowProviderStatus>;
}

const maintenanceCountersSchema = z.strictObject({
  claimed: z.number().int().nonnegative().safe(),
  dispatched: z.number().int().nonnegative().safe(),
  reconciled: z.number().int().nonnegative().safe(),
  retried: z.number().int().nonnegative().safe(),
  failed: z.number().int().nonnegative().safe(),
  hasMore: z.boolean(),
  oldestDueAgeSeconds: z.number().nonnegative().finite(),
  oldestAcknowledgedUnclaimedAgeSeconds: z.number().nonnegative().finite(),
});

export const workshopWorkflowDispatchMaintenanceExecutionSchemaV1 =
  maintenanceCountersSchema;

export const workshopWorkflowDispatchMaintenanceSummarySchemaV1 =
  createEnvelopeSchema(1, z.strictObject({
    environment: z.enum(['preview', 'production']),
    local: maintenanceCountersSchema,
    relayedPreview: maintenanceCountersSchema.nullable(),
  }));

export const workshopWorkflowDispatchMaintenanceSummaryCodec =
  createVersionedEnvelopeCodec({
    schemaVersion: 1,
    dataSchema: workshopWorkflowDispatchMaintenanceSummarySchemaV1.shape.data,
    persistedSchema: workshopWorkflowDispatchMaintenanceSummarySchemaV1,
    migrate: (persisted) => persisted.data,
  });

export type WorkshopWorkflowDispatchMaintenanceExecution = z.infer<
  typeof workshopWorkflowDispatchMaintenanceExecutionSchemaV1
>;
