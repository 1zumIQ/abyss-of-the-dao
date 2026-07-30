import 'server-only';

import type { z } from 'zod';

import {
  publicationWorkflowArtifactStepOutputCodec,
  publicationWorkflowArtifactResultSchema,
  publicationWorkflowAssetStepOutputCodec,
  publicationWorkflowAssetResultSchema,
  publicationWorkflowAssetWorkResultSchema,
  publicationWorkflowAssetWorkStepInputCodec,
  publicationWorkflowAssetWorkStepOutputCodec,
  publicationWorkflowClaimedStepInputCodec,
  publicationWorkflowClaimStepOutputCodec,
  publicationWorkflowClaimResultSchema,
  publicationWorkflowFailureRecordSchemaV2,
  publicationWorkflowFailureRecordStepResultCodec,
  publicationWorkflowFailureStepInputCodec,
  publicationWorkflowInputCodec,
  publicationWorkflowPlanResultSchema,
  publicationWorkflowPlanStepOutputCodec,
  publicationWorkflowPrepareRegistryResultSchema,
  publicationWorkflowPrepareRegistryStepOutputCodec,
  publicationWorkflowPublishRegistryResultSchema,
  publicationWorkflowPublishRegistryStepInputCodec,
  publicationWorkflowPublishRegistryStepOutputCodec,
  publicationWorkflowRunIdSchema,
  type ClassifiedPublicationWorkflowFailure,
  type PublicationWorkflowArtifactStepOutputEnvelopeV1,
  type PublicationWorkflowAssetStepOutputEnvelopeV1,
  type PublicationWorkflowAssetWorkStepOutputEnvelopeV1,
  type PublicationWorkflowClaimedStepInputDataV1,
  type PublicationWorkflowClaimStepOutputEnvelopeV1,
  type PublicationWorkflowFailureAddress,
  type PublicationWorkflowFailureRecordStepResultDataV2,
  type PublicationWorkflowFailureRecordStepResultEnvelopeV2,
  type PublicationWorkflowFence,
  type PublicationWorkflowInputDataV1,
  type PublicationWorkflowOperationPhase,
  type PublicationWorkflowPlanStepOutputEnvelopeV1,
  type PublicationWorkflowPrepareRegistryStepOutputEnvelopeV1,
  type PublicationWorkflowPublishRegistryStepOutputEnvelopeV1,
  type PublicationWorkflowStepOutcome,
} from '@/modules/publication/domain';
import {
  WorkshopPublicationError,
} from '@/modules/publication/server/publication-error';
import {
  getWorkshopPublicationWorkflowStepService,
  getWorkshopRegistryPublicationWorkflowStepService,
} from './step-service';
import { executePublicationWorkflowOperation } from './step-execution';

export const PUBLICATION_WORKFLOW_STEP_MAX_RETRIES = 3;

export type PublicationWorkflowOperationContext = Readonly<{
  workflowRunId: string;
  attempt: number;
}>;

export class PublicationWorkflowBoundaryError extends Error {
  readonly code = 'PUBLICATION_WORKFLOW_BOUNDARY_INVALID';

  constructor(message: string) {
    super(message);
    this.name = 'PublicationWorkflowBoundaryError';
  }
}

export class PublicationWorkflowRetryError extends Error {
  readonly code = 'PUBLICATION_WORKFLOW_RETRY';

  constructor(
    message: string,
    readonly retryAfterMs?: number,
  ) {
    super(message);
    this.name = 'PublicationWorkflowRetryError';
  }
}

function safeStepLog(
  event: 'start' | 'completed' | 'failed',
  phase: PublicationWorkflowOperationPhase | 'record_failure',
  address: PublicationWorkflowInputDataV1,
  workflowRunId: string,
  generation: number | null,
  failureCode?: string,
): void {
  console.info('[workshop-publication]', {
    event,
    phase,
    releasePublicationId: address.releasePublicationId,
    attemptId: address.attemptId,
    workflowRunId,
    generation,
    ...(failureCode === undefined ? {} : { failureCode }),
  });
}

function runId(value: string): string {
  const parsed = publicationWorkflowRunIdSchema.safeParse(value);
  if (!parsed.success) {
    throw new PublicationWorkflowBoundaryError(
      'Publication Workflow run identity is invalid',
    );
  }
  return parsed.data;
}

function workflowInput(persisted: unknown) {
  const parsed = publicationWorkflowInputCodec.safeDecode(persisted);
  if (!parsed.success) {
    throw new PublicationWorkflowBoundaryError('Publication Workflow input is invalid');
  }
  return parsed.data.data;
}

function claimedInput(persisted: unknown) {
  const parsed = publicationWorkflowClaimedStepInputCodec.safeDecode(persisted);
  if (!parsed.success) {
    throw new PublicationWorkflowBoundaryError(
      'Publication Workflow claimed step input is invalid',
    );
  }
  return parsed.data.data;
}

function assetInput(persisted: unknown) {
  const parsed = publicationWorkflowAssetWorkStepInputCodec.safeDecode(persisted);
  if (!parsed.success) {
    throw new PublicationWorkflowBoundaryError(
      'Publication Workflow asset work input is invalid',
    );
  }
  return parsed.data.data;
}

function registryInput(persisted: unknown) {
  const parsed = publicationWorkflowPublishRegistryStepInputCodec.safeDecode(persisted);
  if (!parsed.success) {
    throw new PublicationWorkflowBoundaryError(
      'Registry publication Workflow step input is invalid',
    );
  }
  return parsed.data.data;
}

function fence(
  input: PublicationWorkflowClaimedStepInputDataV1,
  workflowRunId: string,
): PublicationWorkflowFence {
  const { generation, ...address } = input;
  return Object.freeze({
    ...address,
    generation,
    workflowRunId,
  });
}

type FailureClassifier<Phase> = Readonly<{
  classifyFailure(
    phase: Phase,
    error: unknown,
  ): ClassifiedPublicationWorkflowFailure;
}>;

async function executeOperation<Value, Phase extends PublicationWorkflowOperationPhase>(
  service: FailureClassifier<Phase>,
  phase: Phase,
  address: PublicationWorkflowInputDataV1,
  workflowRunId: string,
  generation: number | null,
  attempt: number,
  valueSchema: z.ZodType<Value>,
  operation: () => Promise<unknown>,
): Promise<PublicationWorkflowStepOutcome<Value>> {
  safeStepLog('start', phase, address, workflowRunId, generation);
  const execution = await executePublicationWorkflowOperation({
    service,
    phase,
    valueSchema,
    operation,
    attempt,
    maxRetries: PUBLICATION_WORKFLOW_STEP_MAX_RETRIES,
  });
  if (execution.status === 'retry') {
    throw new PublicationWorkflowRetryError(
      execution.failure.safeMessage,
      execution.retryAfterMs,
    );
  }
  if (execution.status === 'failed') {
    safeStepLog(
      'failed',
      phase,
      address,
      workflowRunId,
      generation,
      execution.failure.code,
    );
    return execution;
  }
  safeStepLog('completed', phase, address, workflowRunId, generation);
  return execution;
}

export async function registerPublicationAttemptOperation(
  persisted: unknown,
  context: PublicationWorkflowOperationContext,
): Promise<PublicationWorkflowClaimStepOutputEnvelopeV1> {
  const address = workflowInput(persisted);
  const workflowRunId = runId(context.workflowRunId);
  const service = getWorkshopPublicationWorkflowStepService();
  const outcome = await executeOperation(
    service,
    'register_attempt',
    address,
    workflowRunId,
    null,
    context.attempt,
    publicationWorkflowClaimResultSchema,
    () => service.registerAndClaimAttempt({ ...address, workflowRunId }),
  );
  return publicationWorkflowClaimStepOutputCodec.encode(outcome);
}

export async function planPublicationObjectsOperation(
  persisted: unknown,
  context: PublicationWorkflowOperationContext,
): Promise<PublicationWorkflowPlanStepOutputEnvelopeV1> {
  const input = claimedInput(persisted);
  const workflowRunId = runId(context.workflowRunId);
  const executionFence = fence(input, workflowRunId);
  const service = getWorkshopPublicationWorkflowStepService();
  const outcome = await executeOperation(
    service,
    'plan_objects',
    input,
    workflowRunId,
    executionFence.generation,
    context.attempt,
    publicationWorkflowPlanResultSchema,
    () => service.planObjects(executionFence),
  );
  return publicationWorkflowPlanStepOutputCodec.encode(outcome);
}

export async function listUnverifiedPublicationAssetsOperation(
  persisted: unknown,
  context: PublicationWorkflowOperationContext,
): Promise<PublicationWorkflowAssetWorkStepOutputEnvelopeV1> {
  const input = claimedInput(persisted);
  const workflowRunId = runId(context.workflowRunId);
  const executionFence = fence(input, workflowRunId);
  const service = getWorkshopPublicationWorkflowStepService();
  const outcome = await executeOperation(
    service,
    'publish_assets',
    input,
    workflowRunId,
    executionFence.generation,
    context.attempt,
    publicationWorkflowAssetWorkResultSchema,
    () => service.listUnverifiedAssetObjectIds(executionFence),
  );
  return publicationWorkflowAssetWorkStepOutputCodec.encode(outcome);
}

export async function publishPublicationAssetOperation(
  persisted: unknown,
  context: PublicationWorkflowOperationContext,
): Promise<PublicationWorkflowAssetStepOutputEnvelopeV1> {
  const input = assetInput(persisted);
  const { objectId, ...claimed } = input;
  const workflowRunId = runId(context.workflowRunId);
  const executionFence = fence(claimed, workflowRunId);
  const service = getWorkshopPublicationWorkflowStepService();
  const outcome = await executeOperation(
    service,
    'publish_assets',
    claimed,
    workflowRunId,
    executionFence.generation,
    context.attempt,
    publicationWorkflowAssetResultSchema,
    () => service.publishAsset(executionFence, objectId),
  );
  return publicationWorkflowAssetStepOutputCodec.encode(outcome);
}

export async function buildPublicationArtifactOperation(
  persisted: unknown,
  context: PublicationWorkflowOperationContext,
): Promise<PublicationWorkflowArtifactStepOutputEnvelopeV1> {
  const input = claimedInput(persisted);
  const workflowRunId = runId(context.workflowRunId);
  const executionFence = fence(input, workflowRunId);
  const service = getWorkshopPublicationWorkflowStepService();
  const outcome = await executeOperation(
    service,
    'build_artifact',
    input,
    workflowRunId,
    executionFence.generation,
    context.attempt,
    publicationWorkflowArtifactResultSchema,
    () => service.buildAndPublishArtifact(executionFence),
  );
  return publicationWorkflowArtifactStepOutputCodec.encode(outcome);
}

export async function prepareRegistryPublicationOperation(
  persisted: unknown,
  context: PublicationWorkflowOperationContext,
): Promise<PublicationWorkflowPrepareRegistryStepOutputEnvelopeV1> {
  const input = claimedInput(persisted);
  const workflowRunId = runId(context.workflowRunId);
  const executionFence = fence(input, workflowRunId);
  const service = getWorkshopRegistryPublicationWorkflowStepService();
  const outcome = await executeOperation(
    service,
    'prepare_registry_publication',
    input,
    workflowRunId,
    executionFence.generation,
    context.attempt,
    publicationWorkflowPrepareRegistryResultSchema,
    async () => Object.freeze({
      fence: executionFence,
      ...await service.prepareRegistryPublication({ fence: executionFence }),
    }),
  );
  return publicationWorkflowPrepareRegistryStepOutputCodec.encode(outcome);
}

export async function publishRegistrySnapshotOperation(
  persisted: unknown,
  context: PublicationWorkflowOperationContext,
): Promise<PublicationWorkflowPublishRegistryStepOutputEnvelopeV1> {
  const input = registryInput(persisted);
  const workflowRunId = runId(context.workflowRunId);
  if (input.fence.workflowRunId !== workflowRunId) {
    throw new PublicationWorkflowBoundaryError(
      'Registry publication Workflow fence is invalid',
    );
  }
  const address = Object.freeze({
    releasePublicationId: input.fence.releasePublicationId,
    attemptId: input.fence.attemptId,
  });
  const service = getWorkshopRegistryPublicationWorkflowStepService();
  const outcome = await executeOperation(
    service,
    'publish_registry_snapshot',
    address,
    workflowRunId,
    input.fence.generation,
    context.attempt,
    publicationWorkflowPublishRegistryResultSchema,
    () => service.publishRegistrySnapshot(input),
  );
  return publicationWorkflowPublishRegistryStepOutputCodec.encode(outcome);
}

export async function recordPublicationExecutionFailureOperation(
  persisted: unknown,
  context: PublicationWorkflowOperationContext,
): Promise<PublicationWorkflowFailureRecordStepResultEnvelopeV2> {
  const parsed = publicationWorkflowFailureStepInputCodec.safeDecode(persisted);
  if (!parsed.success) {
    throw new PublicationWorkflowBoundaryError(
      'Publication Workflow failure record is invalid',
    );
  }
  const {
    generation,
    phase,
    failure,
    ...address
  } = parsed.data.data;
  const workflowRunId = runId(context.workflowRunId);
  const failureAddress: PublicationWorkflowFailureAddress = Object.freeze({
    ...address,
    generation,
    workflowRunId,
  });
  const failureRecord = publicationWorkflowFailureRecordSchemaV2.parse({
    address: failureAddress,
    phase,
    failure,
  });
  safeStepLog(
    'start',
    'record_failure',
    address,
    workflowRunId,
    generation,
    failure.code,
  );
  let result: PublicationWorkflowFailureRecordStepResultDataV2;
  if (phase.owner === 'core') {
    try {
      await getWorkshopPublicationWorkflowStepService().recordExecutionFailure({
        address: failureAddress,
        failure,
      });
      result = { status: 'recorded' as const };
    } catch (error) {
      if (error instanceof WorkshopPublicationError && !error.failure.retryable) {
        throw new PublicationWorkflowBoundaryError(
          'Publication failure record is already terminal',
        );
      }
      throw new PublicationWorkflowRetryError(
        'Publication failure status could not be persisted safely',
      );
    }
  } else {
    try {
      result = await getWorkshopRegistryPublicationWorkflowStepService()
        .recordExecutionFailure(failureRecord);
    } catch {
      throw new PublicationWorkflowRetryError(
        'Registry publication failure could not be reconciled safely',
      );
    }
  }
  safeStepLog(
    'completed',
    'record_failure',
    address,
    workflowRunId,
    generation,
    failure.code,
  );
  return publicationWorkflowFailureRecordStepResultCodec.encode(result);
}
