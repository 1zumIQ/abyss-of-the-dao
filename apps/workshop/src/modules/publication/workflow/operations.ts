import 'server-only';

import { z } from 'zod';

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
  publicationWorkflowFailureRecordSchemaV1,
  publicationWorkflowFailureRecordStepResultCodec,
  publicationWorkflowFailureStepInputCodec,
  publicationWorkflowInputCodec,
  publicationWorkflowPrepareRegistryResultSchema,
  publicationWorkflowPrepareRegistryStepOutputCodec,
  publicationWorkflowPublishRegistryResultSchema,
  publicationWorkflowPublishRegistryStepInputCodec,
  publicationWorkflowPublishRegistryStepOutputCodec,
  publicationWorkflowSealRegistryStepOutputCodec,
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
  type PublicationWorkflowOperationPhase,
  type PublicationWorkflowPrepareRegistryStepOutputEnvelopeV1,
  type PublicationWorkflowPublishRegistryStepOutputEnvelopeV2,
  type PublicationWorkflowRegistryWaitResult,
  type PublicationWorkflowStepOutcome,
} from '@/modules/publication/domain';
import {
  WorkshopPublicationError,
} from '@/modules/publication/server/publication-error';
import {
  getWorkshopPublicationWorkflowStepService,
  getWorkshopRegistryPublicationWorkflowStepService,
} from '@/modules/publication/workflow/step-service';
import {
  PublicationWorkflowBoundaryError,
  PublicationWorkflowRetryError,
  PUBLICATION_WORKFLOW_STEP_MAX_RETRIES,
} from './operation-policy';
import {
  classifyPublicationWorkflowOperationFailure,
  executePublicationWorkflowOperation,
} from './step-execution';

export {
  PublicationWorkflowBoundaryError,
  PublicationWorkflowRetryError,
  PUBLICATION_WORKFLOW_STEP_MAX_RETRIES,
} from './operation-policy';

export type PublicationWorkflowOperationContext = Readonly<{
  workflowRunId: string;
  attempt: number;
}>;

const REGISTRY_PUBLICATION_QUEUE_BUSY = 'REGISTRY_PUBLICATION_QUEUE_BUSY';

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
  { attempt, workflowRunId }: PublicationWorkflowOperationContext,
  valueSchema: z.ZodType<Value>,
  operation: () => Promise<unknown>,
): Promise<PublicationWorkflowStepOutcome<Value>> {
  const execution = await executePublicationWorkflowOperation({
    service,
    phase,
    valueSchema,
    operation,
    attempt,
    workflowRunId,
    maxRetries: PUBLICATION_WORKFLOW_STEP_MAX_RETRIES,
  });
  if (execution.status === 'retry') {
    throw new PublicationWorkflowRetryError(
      execution.failure.safeMessage,
      execution.retryAfterMs,
    );
  }
  if (execution.status === 'waiting') {
    throw new PublicationWorkflowBoundaryError(
      'Publication Workflow operation returned an unsupported wait state',
    );
  }
  if (execution.status === 'failed') {
    return execution;
  }
  return execution;
}

async function executeRegistryQueueOperation<Value>(
  service: FailureClassifier<'publish_registry_snapshot'>,
  { attempt, workflowRunId }: PublicationWorkflowOperationContext,
  valueSchema: z.ZodType<Value>,
  operation: () => Promise<unknown>,
): Promise<PublicationWorkflowStepOutcome<Value> | PublicationWorkflowRegistryWaitResult> {
  const execution = await executePublicationWorkflowOperation({
    service,
    phase: 'publish_registry_snapshot',
    valueSchema,
    operation,
    attempt,
    workflowRunId,
    maxRetries: PUBLICATION_WORKFLOW_STEP_MAX_RETRIES,
    waitingFailureCode: REGISTRY_PUBLICATION_QUEUE_BUSY,
  });
  if (execution.status === 'retry') {
    throw new PublicationWorkflowRetryError(
      execution.failure.safeMessage,
      execution.retryAfterMs,
    );
  }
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
    context,
    publicationWorkflowClaimResultSchema,
    () => service.registerAndClaimAttempt({ ...address, workflowRunId }),
  );
  return publicationWorkflowClaimStepOutputCodec.encode(outcome);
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
    context,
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
    context,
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
    context,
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
    context,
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
): Promise<PublicationWorkflowPublishRegistryStepOutputEnvelopeV2> {
  const input = registryInput(persisted);
  const workflowRunId = runId(context.workflowRunId);
  if (input.fence.workflowRunId !== workflowRunId) {
    throw new PublicationWorkflowBoundaryError(
      'Registry publication Workflow fence is invalid',
    );
  }
  const service = getWorkshopRegistryPublicationWorkflowStepService();
  const outcome = await executeRegistryQueueOperation(
    service,
    context,
    publicationWorkflowPublishRegistryResultSchema,
    () => service.publishRegistrySnapshot(input),
  );
  return publicationWorkflowPublishRegistryStepOutputCodec.encode(outcome);
}

export async function sealRegistrySnapshotOperation(
  persisted: unknown,
  context: PublicationWorkflowOperationContext,
) {
  const input = registryInput(persisted);
  const workflowRunId = runId(context.workflowRunId);
  if (input.fence.workflowRunId !== workflowRunId) {
    throw new PublicationWorkflowBoundaryError(
      'Registry publication Workflow fence is invalid',
    );
  }
  const service = getWorkshopRegistryPublicationWorkflowStepService();
  const outcome = await executeRegistryQueueOperation(
    service,
    context,
    z.null(),
    async () => {
      await service.sealRegistrySnapshot(input);
      return null;
    },
  );
  return publicationWorkflowSealRegistryStepOutputCodec.encode(outcome);
}

export async function commitRegistrySnapshotOperation(
  persisted: unknown,
  context: PublicationWorkflowOperationContext,
) {
  const input = registryInput(persisted);
  const workflowRunId = runId(context.workflowRunId);
  if (input.fence.workflowRunId !== workflowRunId) {
    throw new PublicationWorkflowBoundaryError(
      'Registry publication Workflow fence is invalid',
    );
  }
  const service = getWorkshopRegistryPublicationWorkflowStepService();
  const outcome = await executeRegistryQueueOperation(
    service,
    context,
    publicationWorkflowPublishRegistryResultSchema,
    () => service.commitRegistrySnapshot(input),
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
  const failureRecord = publicationWorkflowFailureRecordSchemaV1.parse({
    address: failureAddress,
    phase,
    failure,
  });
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
    const service = getWorkshopRegistryPublicationWorkflowStepService();
    try {
      result = await service.recordExecutionFailure(failureRecord);
    } catch (error) {
      const classified = classifyPublicationWorkflowOperationFailure(
        service,
        phase.phase,
        error,
      );
      if (
        classified?.failure.code === REGISTRY_PUBLICATION_QUEUE_BUSY
        && classified.failure.retryable
        && classified.retryAfterMs !== undefined
      ) {
        result = Object.freeze({
          status: 'waiting',
          retryAfterMs: classified.retryAfterMs,
        });
      } else {
        throw new PublicationWorkflowRetryError(
          'Registry publication failure could not be reconciled safely',
        );
      }
    }
  }
  return publicationWorkflowFailureRecordStepResultCodec.encode(result);
}
