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
  getWorkshopPublicationWorkflowStepService,
} from '@/modules/publication/server';
import {
  publicationFailureSchemaV1,
  publicationWorkflowArtifactResultSchema,
  publicationWorkflowAssetResultSchema,
  publicationWorkflowClaimResultSchema,
  publicationWorkflowFinalizeResultSchema,
  publicationWorkflowInputDataSchemaV1,
  publicationWorkflowInputCodec,
  publicationWorkflowPlanResultSchema,
  publicationWorkflowRunIdSchema,
  type PublicationWorkflowArtifactResult,
  type PublicationWorkflowAssetResult,
  type PublicationWorkflowClaimResult,
  type PublicationWorkflowFailureAddress,
  type PublicationWorkflowFailurePhase,
  type PublicationWorkflowFinalizeResult,
  type PublicationWorkflowFence,
  type PublicationWorkflowInputDataV1,
  type PublicationWorkflowInputEnvelopeV1,
  type PublicationWorkflowPlanResult,
  type PublicationWorkflowStepOutcome,
  type WorkshopPublicationWorkflowStepService,
} from '@/modules/publication/domain';
import { executePublicationWorkflowOperation } from './step-execution';

export const PUBLICATION_WORKFLOW_STEP_MAX_RETRIES = 3;

function safeStepLog(
  event: 'start' | 'completed' | 'failed',
  phase: PublicationWorkflowFailurePhase | 'record_failure',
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

function parseAddress(input: PublicationWorkflowInputDataV1): PublicationWorkflowInputDataV1 {
  const parsed = publicationWorkflowInputDataSchemaV1.safeParse(input);
  if (!parsed.success) {
    throw new FatalError('Publication Workflow address is invalid');
  }
  return parsed.data;
}

function parseWorkflowRunId(value: string): string {
  const parsed = publicationWorkflowRunIdSchema.safeParse(value);
  if (!parsed.success) {
    throw new FatalError('Publication Workflow run identity is invalid');
  }
  return parsed.data;
}

function fence(
  input: PublicationWorkflowInputDataV1,
  generation: number,
  runId: string,
): PublicationWorkflowFence {
  return Object.freeze({
    ...parseAddress(input),
    generation,
    workflowRunId: runId,
  });
}

async function executeOperation<Value>(
  service: WorkshopPublicationWorkflowStepService,
  phase: PublicationWorkflowFailurePhase,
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
  envelope: PublicationWorkflowInputEnvelopeV1,
): Promise<PublicationWorkflowStepOutcome<PublicationWorkflowClaimResult>> {
  'use step';

  const decoded = publicationWorkflowInputCodec.safeDecode(envelope);
  if (!decoded.success) {
    throw new FatalError('Publication Workflow input is invalid');
  }
  const address = decoded.data.data;
  const runId = parseWorkflowRunId(
    getWorkflowMetadata().workflowRunId,
  );
  const service = getWorkshopPublicationWorkflowStepService();
  return executeOperation(
    service,
    'register_attempt',
    address,
    runId,
    null,
    publicationWorkflowClaimResultSchema,
    () => service.registerAndClaimAttempt({ ...address, workflowRunId: runId }),
  );
}
registerPublicationAttemptStep.maxRetries = PUBLICATION_WORKFLOW_STEP_MAX_RETRIES;

export async function planPublicationObjectsStep(
  input: PublicationWorkflowInputDataV1,
  generation: number,
): Promise<PublicationWorkflowStepOutcome<PublicationWorkflowPlanResult>> {
  'use step';

  const address = parseAddress(input);
  const runId = parseWorkflowRunId(
    getWorkflowMetadata().workflowRunId,
  );
  const executionFence = fence(address, generation, runId);
  const service = getWorkshopPublicationWorkflowStepService();
  return executeOperation(
    service,
    'plan_objects',
    address,
    runId,
    executionFence.generation,
    publicationWorkflowPlanResultSchema,
    () => service.planObjects(executionFence),
  );
}
planPublicationObjectsStep.maxRetries = PUBLICATION_WORKFLOW_STEP_MAX_RETRIES;

export async function publishPublicationAssetsStep(
  input: PublicationWorkflowInputDataV1,
  generation: number,
): Promise<PublicationWorkflowStepOutcome<PublicationWorkflowAssetResult>> {
  'use step';

  const address = parseAddress(input);
  const runId = parseWorkflowRunId(
    getWorkflowMetadata().workflowRunId,
  );
  const executionFence = fence(address, generation, runId);
  const service = getWorkshopPublicationWorkflowStepService();
  return executeOperation(
    service,
    'publish_assets',
    address,
    runId,
    executionFence.generation,
    publicationWorkflowAssetResultSchema,
    () => service.publishAssets(executionFence),
  );
}
publishPublicationAssetsStep.maxRetries = PUBLICATION_WORKFLOW_STEP_MAX_RETRIES;

export async function buildPublicationArtifactStep(
  input: PublicationWorkflowInputDataV1,
  generation: number,
): Promise<PublicationWorkflowStepOutcome<PublicationWorkflowArtifactResult>> {
  'use step';

  const address = parseAddress(input);
  const runId = parseWorkflowRunId(
    getWorkflowMetadata().workflowRunId,
  );
  const executionFence = fence(address, generation, runId);
  const service = getWorkshopPublicationWorkflowStepService();
  return executeOperation(
    service,
    'build_artifact',
    address,
    runId,
    executionFence.generation,
    publicationWorkflowArtifactResultSchema,
    () => service.buildAndPublishArtifact(executionFence),
  );
}
buildPublicationArtifactStep.maxRetries = PUBLICATION_WORKFLOW_STEP_MAX_RETRIES;

export async function finalizePublicationStep(
  input: PublicationWorkflowInputDataV1,
  generation: number,
): Promise<PublicationWorkflowStepOutcome<PublicationWorkflowFinalizeResult>> {
  'use step';

  const address = parseAddress(input);
  const runId = parseWorkflowRunId(
    getWorkflowMetadata().workflowRunId,
  );
  const executionFence = fence(address, generation, runId);
  const service = getWorkshopPublicationWorkflowStepService();
  return executeOperation(
    service,
    'finalize_publication',
    address,
    runId,
    executionFence.generation,
    publicationWorkflowFinalizeResultSchema,
    () => service.finalizePublication(executionFence),
  );
}
finalizePublicationStep.maxRetries = PUBLICATION_WORKFLOW_STEP_MAX_RETRIES;

export async function recordPublicationExecutionFailureStep(
  input: PublicationWorkflowInputDataV1,
  generation: number | null,
  failure: unknown,
): Promise<void> {
  'use step';

  const address = parseAddress(input);
  const runId = parseWorkflowRunId(
    getWorkflowMetadata().workflowRunId,
  );
  const parsedFailureResult = publicationFailureSchemaV1.safeParse(failure);
  if (!parsedFailureResult.success) {
    throw new FatalError('Publication Workflow failure record is invalid');
  }
  const parsedFailure = parsedFailureResult.data;
  const failureAddress: PublicationWorkflowFailureAddress = Object.freeze({
    ...address,
    generation,
    workflowRunId: runId,
  });
  safeStepLog(
    'start',
    'record_failure',
    address,
    runId,
    generation,
    parsedFailure.code,
  );
  try {
    await getWorkshopPublicationWorkflowStepService().recordExecutionFailure({
      address: failureAddress,
      failure: parsedFailure,
    });
  } catch (error) {
    if (error instanceof WorkshopPublicationError && !error.failure.retryable) {
      throw new FatalError('Publication failure record is already terminal');
    }
    throw new RetryableError(
      'Publication failure status could not be persisted safely',
    );
  }
  safeStepLog(
    'completed',
    'record_failure',
    address,
    runId,
    generation,
    parsedFailure.code,
  );
}
recordPublicationExecutionFailureStep.maxRetries = PUBLICATION_WORKFLOW_STEP_MAX_RETRIES;
