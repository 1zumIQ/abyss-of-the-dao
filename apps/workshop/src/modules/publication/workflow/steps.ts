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
  getWorkshopPublicationWorkflowStepService,
} from '@/modules/publication/workflow/step-service';
import {
  publicationWorkflowArtifactStepOutputCodec,
  publicationWorkflowArtifactResultSchema,
  publicationWorkflowAssetStepOutputCodec,
  publicationWorkflowAssetResultSchema,
  publicationWorkflowClaimedStepInputCodec,
  publicationWorkflowClaimStepOutputCodec,
  publicationWorkflowClaimResultSchema,
  publicationWorkflowFailureRecordStepResultCodec,
  publicationWorkflowFailureStepInputCodec,
  publicationWorkflowFinalizeStepOutputCodec,
  publicationWorkflowFinalizeResultSchema,
  publicationWorkflowInputCodec,
  publicationWorkflowPlanStepOutputCodec,
  publicationWorkflowPlanResultSchema,
  publicationWorkflowRunIdSchema,
  type PublicationWorkflowArtifactStepOutputEnvelopeV1,
  type PublicationWorkflowAssetStepOutputEnvelopeV1,
  type PublicationWorkflowClaimedStepInputDataV1,
  type PublicationWorkflowClaimStepOutputEnvelopeV1,
  type PublicationWorkflowFailureRecordStepResultEnvelopeV1,
  type PublicationWorkflowFailureAddress,
  type PublicationWorkflowFailurePhase,
  type PublicationWorkflowFinalizeStepOutputEnvelopeV1,
  type PublicationWorkflowFence,
  type PublicationWorkflowInputDataV1,
  type PublicationWorkflowPlanStepOutputEnvelopeV1,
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

export async function publishPublicationAssetsStep(
  ...rawArguments: unknown[]
): Promise<PublicationWorkflowAssetStepOutputEnvelopeV1> {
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
    publicationWorkflowAssetResultSchema,
    () => service.publishAssets(executionFence),
  );
  return publicationWorkflowAssetStepOutputCodec.encode(outcome);
}
publishPublicationAssetsStep.maxRetries = PUBLICATION_WORKFLOW_STEP_MAX_RETRIES;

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

export async function finalizePublicationStep(
  ...rawArguments: unknown[]
): Promise<PublicationWorkflowFinalizeStepOutputEnvelopeV1> {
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
    'finalize_publication',
    address,
    runId,
    executionFence.generation,
    publicationWorkflowFinalizeResultSchema,
    () => service.finalizePublication(executionFence),
  );
  return publicationWorkflowFinalizeStepOutputCodec.encode(outcome);
}
finalizePublicationStep.maxRetries = PUBLICATION_WORKFLOW_STEP_MAX_RETRIES;

export async function recordPublicationExecutionFailureStep(
  ...rawArguments: unknown[]
): Promise<PublicationWorkflowFailureRecordStepResultEnvelopeV1> {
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
  safeStepLog(
    'start',
    'record_failure',
    address,
    runId,
    generation,
    failure.code,
  );
  try {
    await getWorkshopPublicationWorkflowStepService().recordExecutionFailure({
      address: failureAddress,
      failure,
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
    failure.code,
  );
  return publicationWorkflowFailureRecordStepResultCodec.encode({ recorded: true });
}
recordPublicationExecutionFailureStep.maxRetries = PUBLICATION_WORKFLOW_STEP_MAX_RETRIES;
