import 'server-only';

import {
  FatalError,
  getStepMetadata,
  getWorkflowMetadata,
  RetryableError,
} from 'workflow';
import type { z } from 'zod';

import {
  WorkshopPublicationError,
} from '@/modules/publication/server';
import {
  getWorkshopRegistryPublicationWorkflowStepService,
  getWorkshopPublicationWorkflowStepService,
} from '@/modules/publication/workflow/step-service';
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
  publicationWorkflowFailureRecordStepResultCodec,
  publicationWorkflowFailureRecordSchemaV2,
  publicationWorkflowFailureStepInputCodec,
  publicationWorkflowInputCodec,
  publicationWorkflowPlanStepOutputCodec,
  publicationWorkflowPlanResultSchema,
  publicationWorkflowPrepareRegistryResultSchema,
  publicationWorkflowPrepareRegistryStepOutputCodec,
  publicationWorkflowPublishRegistryResultSchema,
  publicationWorkflowPublishRegistryStepInputCodec,
  publicationWorkflowPublishRegistryStepOutputCodec,
  publicationWorkflowRunIdSchema,
  type ClassifiedPublicationWorkflowFailure,
  type PublicationWorkflowArtifactStepOutputEnvelopeV1,
  type PublicationWorkflowAssetStepOutputEnvelopeV1,
  type PublicationWorkflowAssetWorkStepInputDataV1,
  type PublicationWorkflowAssetWorkStepOutputEnvelopeV1,
  type PublicationWorkflowClaimedStepInputDataV1,
  type PublicationWorkflowClaimStepOutputEnvelopeV1,
  type PublicationWorkflowFailureRecordStepResultEnvelopeV2,
  type PublicationWorkflowFailureRecordStepResultDataV2,
  type PublicationWorkflowFailureAddress,
  type PublicationWorkflowFence,
  type PublicationWorkflowInputDataV1,
  type PublicationWorkflowOperationPhase,
  type PublicationWorkflowPlanStepOutputEnvelopeV1,
  type PublicationWorkflowPrepareRegistryStepOutputEnvelopeV1,
  type PublicationWorkflowPublishRegistryStepInputDataV1,
  type PublicationWorkflowPublishRegistryStepOutputEnvelopeV1,
  type PublicationWorkflowStepOutcome,
} from '@/modules/publication/domain';
import { executePublicationWorkflowOperation } from './step-execution';

export const PUBLICATION_WORKFLOW_STEP_MAX_RETRIES = 3;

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

function parseWorkflowInput(rawArguments: readonly unknown[]): PublicationWorkflowInputDataV1 {
  const parsed = rawArguments.length === 1
    ? publicationWorkflowInputCodec.safeDecode(rawArguments[0])
    : null;
  if (parsed === null || !parsed.success) {
    throw new FatalError('Publication Workflow input is invalid');
  }
  return parsed.data.data;
}

function parseClaimedStepInput(
  rawArguments: readonly unknown[],
): PublicationWorkflowClaimedStepInputDataV1 {
  const persisted = rawArguments.length === 1
    ? rawArguments[0]
    : rawArguments;
  const parsed = publicationWorkflowClaimedStepInputCodec.safeDecode(persisted);
  if (!parsed.success) {
    throw new FatalError('Publication Workflow claimed step input is invalid');
  }
  return parsed.data.data;
}

function parseAssetWorkStepInput(
  rawArguments: readonly unknown[],
): PublicationWorkflowAssetWorkStepInputDataV1 {
  const parsed = rawArguments.length === 1
    ? publicationWorkflowAssetWorkStepInputCodec.safeDecode(rawArguments[0])
    : null;
  if (parsed === null || !parsed.success) {
    throw new FatalError('Publication Workflow asset work input is invalid');
  }
  return parsed.data.data;
}

function parsePublishRegistryStepInput(
  rawArguments: readonly unknown[],
): PublicationWorkflowPublishRegistryStepInputDataV1 {
  const parsed = rawArguments.length === 1
    ? publicationWorkflowPublishRegistryStepInputCodec.safeDecode(rawArguments[0])
    : null;
  if (parsed === null || !parsed.success) {
    throw new FatalError('Registry publication Workflow step input is invalid');
  }
  return parsed.data.data;
}

function parseWorkflowRunId(value: string): string {
  const parsed = publicationWorkflowRunIdSchema.safeParse(value);
  if (!parsed.success) {
    throw new FatalError('Publication Workflow run identity is invalid');
  }
  return parsed.data;
}

function fence(
  input: PublicationWorkflowClaimedStepInputDataV1,
  runId: string,
): PublicationWorkflowFence {
  const { generation, ...address } = input;
  return Object.freeze({
    ...address,
    generation,
    workflowRunId: runId,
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
  runId: string,
  generation: number | null,
  valueSchema: z.ZodType<Value>,
  operation: () => Promise<unknown>,
): Promise<PublicationWorkflowStepOutcome<Value>> {
  safeStepLog('start', phase, address, runId, generation);
  const execution = await executePublicationWorkflowOperation({
    service,
    phase,
    valueSchema,
    operation,
    attempt: getStepMetadata().attempt,
    maxRetries: PUBLICATION_WORKFLOW_STEP_MAX_RETRIES,
  });
  if (execution.status === 'retry') {
    throw new RetryableError(
      execution.failure.safeMessage,
      execution.retryAfterMs === undefined
        ? undefined
        : { retryAfter: execution.retryAfterMs },
    );
  }
  if (execution.status === 'failed') {
    safeStepLog(
      'failed',
      phase,
      address,
      runId,
      generation,
      execution.failure.code,
    );
    return execution;
  }
  safeStepLog('completed', phase, address, runId, generation);
  return execution;
}

export async function registerPublicationAttemptStep(
  ...rawArguments: unknown[]
): Promise<PublicationWorkflowClaimStepOutputEnvelopeV1> {
  'use step';

  const address = parseWorkflowInput(rawArguments);
  const runId = parseWorkflowRunId(
    getWorkflowMetadata().workflowRunId,
  );
  const service = getWorkshopPublicationWorkflowStepService();
  const outcome = await executeOperation(
    service,
    'register_attempt',
    address,
    runId,
    null,
    publicationWorkflowClaimResultSchema,
    () => service.registerAndClaimAttempt({ ...address, workflowRunId: runId }),
  );
  return publicationWorkflowClaimStepOutputCodec.encode(outcome);
}
registerPublicationAttemptStep.maxRetries = PUBLICATION_WORKFLOW_STEP_MAX_RETRIES;

export async function planPublicationObjectsStep(
  ...rawArguments: unknown[]
): Promise<PublicationWorkflowPlanStepOutputEnvelopeV1> {
  'use step';

  const claimedInput = parseClaimedStepInput(rawArguments);
  const address = claimedInput;
  const runId = parseWorkflowRunId(
    getWorkflowMetadata().workflowRunId,
  );
  const executionFence = fence(claimedInput, runId);
  const service = getWorkshopPublicationWorkflowStepService();
  const outcome = await executeOperation(
    service,
    'plan_objects',
    address,
    runId,
    executionFence.generation,
    publicationWorkflowPlanResultSchema,
    () => service.planObjects(executionFence),
  );
  return publicationWorkflowPlanStepOutputCodec.encode(outcome);
}
planPublicationObjectsStep.maxRetries = PUBLICATION_WORKFLOW_STEP_MAX_RETRIES;

export async function listUnverifiedPublicationAssetsStep(
  ...rawArguments: unknown[]
): Promise<PublicationWorkflowAssetWorkStepOutputEnvelopeV1> {
  'use step';

  const claimedInput = parseClaimedStepInput(rawArguments);
  const address = claimedInput;
  const runId = parseWorkflowRunId(
    getWorkflowMetadata().workflowRunId,
  );
  const executionFence = fence(claimedInput, runId);
  const service = getWorkshopPublicationWorkflowStepService();
  const outcome = await executeOperation(
    service,
    'publish_assets',
    address,
    runId,
    executionFence.generation,
    publicationWorkflowAssetWorkResultSchema,
    () => service.listUnverifiedAssetObjectIds(executionFence),
  );
  return publicationWorkflowAssetWorkStepOutputCodec.encode(outcome);
}
listUnverifiedPublicationAssetsStep.maxRetries =
  PUBLICATION_WORKFLOW_STEP_MAX_RETRIES;

export async function publishPublicationAssetStep(
  ...rawArguments: unknown[]
): Promise<PublicationWorkflowAssetStepOutputEnvelopeV1> {
  'use step';

  const input = parseAssetWorkStepInput(rawArguments);
  const { objectId, ...claimedInput } = input;
  const address = claimedInput;
  const runId = parseWorkflowRunId(
    getWorkflowMetadata().workflowRunId,
  );
  const executionFence = fence(claimedInput, runId);
  const service = getWorkshopPublicationWorkflowStepService();
  const outcome = await executeOperation(
    service,
    'publish_assets',
    address,
    runId,
    executionFence.generation,
    publicationWorkflowAssetResultSchema,
    () => service.publishAsset(executionFence, objectId),
  );
  return publicationWorkflowAssetStepOutputCodec.encode(outcome);
}
publishPublicationAssetStep.maxRetries = PUBLICATION_WORKFLOW_STEP_MAX_RETRIES;

export async function buildPublicationArtifactStep(
  ...rawArguments: unknown[]
): Promise<PublicationWorkflowArtifactStepOutputEnvelopeV1> {
  'use step';

  const claimedInput = parseClaimedStepInput(rawArguments);
  const address = claimedInput;
  const runId = parseWorkflowRunId(
    getWorkflowMetadata().workflowRunId,
  );
  const executionFence = fence(claimedInput, runId);
  const service = getWorkshopPublicationWorkflowStepService();
  const outcome = await executeOperation(
    service,
    'build_artifact',
    address,
    runId,
    executionFence.generation,
    publicationWorkflowArtifactResultSchema,
    () => service.buildAndPublishArtifact(executionFence),
  );
  return publicationWorkflowArtifactStepOutputCodec.encode(outcome);
}
buildPublicationArtifactStep.maxRetries = PUBLICATION_WORKFLOW_STEP_MAX_RETRIES;

export async function prepareRegistryPublicationStep(
  ...rawArguments: unknown[]
): Promise<PublicationWorkflowPrepareRegistryStepOutputEnvelopeV1> {
  'use step';

  const claimedInput = parseClaimedStepInput(rawArguments);
  const address = claimedInput;
  const runId = parseWorkflowRunId(
    getWorkflowMetadata().workflowRunId,
  );
  const executionFence = fence(claimedInput, runId);
  const service = getWorkshopRegistryPublicationWorkflowStepService();
  const outcome = await executeOperation(
    service,
    'prepare_registry_publication',
    address,
    runId,
    executionFence.generation,
    publicationWorkflowPrepareRegistryResultSchema,
    async () => Object.freeze({
      fence: executionFence,
      ...await service.prepareRegistryPublication({ fence: executionFence }),
    }),
  );
  return publicationWorkflowPrepareRegistryStepOutputCodec.encode(outcome);
}
prepareRegistryPublicationStep.maxRetries = PUBLICATION_WORKFLOW_STEP_MAX_RETRIES;

export async function publishRegistrySnapshotStep(
  ...rawArguments: unknown[]
): Promise<PublicationWorkflowPublishRegistryStepOutputEnvelopeV1> {
  'use step';

  const input = parsePublishRegistryStepInput(rawArguments);
  const runId = parseWorkflowRunId(getWorkflowMetadata().workflowRunId);
  if (input.fence.workflowRunId !== runId) {
    throw new FatalError('Registry publication Workflow fence is invalid');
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
    runId,
    input.fence.generation,
    publicationWorkflowPublishRegistryResultSchema,
    () => service.publishRegistrySnapshot(input),
  );
  return publicationWorkflowPublishRegistryStepOutputCodec.encode(outcome);
}
publishRegistrySnapshotStep.maxRetries = PUBLICATION_WORKFLOW_STEP_MAX_RETRIES;

export async function recordPublicationExecutionFailureStep(
  ...rawArguments: unknown[]
): Promise<PublicationWorkflowFailureRecordStepResultEnvelopeV2> {
  'use step';

  const persisted = rawArguments.length === 1
    ? rawArguments[0]
    : rawArguments;
  const parsed = publicationWorkflowFailureStepInputCodec.safeDecode(persisted);
  if (!parsed.success) {
    throw new FatalError('Publication Workflow failure record is invalid');
  }
  const {
    generation,
    phase,
    failure,
    ...address
  } = parsed.data.data;
  const runId = parseWorkflowRunId(
    getWorkflowMetadata().workflowRunId,
  );
  const failureAddress: PublicationWorkflowFailureAddress = Object.freeze({
    ...address,
    generation,
    workflowRunId: runId,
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
    runId,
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
        throw new FatalError('Publication failure record is already terminal');
      }
      throw new RetryableError(
        'Publication failure status could not be persisted safely',
      );
    }
  } else {
    try {
      result = await getWorkshopRegistryPublicationWorkflowStepService()
        .recordExecutionFailure(failureRecord);
    } catch {
      // The Registry service is the only component allowed to distinguish a
      // pre-CAS failure from a committed pointer. Never fall back to the core
      // recorder when reconciliation itself is unavailable.
      throw new RetryableError(
        'Registry publication failure could not be reconciled safely',
      );
    }
  }
  safeStepLog(
    'completed',
    'record_failure',
    address,
    runId,
    generation,
    failure.code,
  );
  return publicationWorkflowFailureRecordStepResultCodec.encode(result);
}
recordPublicationExecutionFailureStep.maxRetries = PUBLICATION_WORKFLOW_STEP_MAX_RETRIES;
