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
  publicationWorkflowClaimStepOutputCodec,
  publicationWorkflowClaimResultSchema,
  publicationWorkflowFailureRecordSchema,
  publicationWorkflowFailureStepInputCodec,
  publicationWorkflowInputCodec,
  publicationWorkflowPrepareRegistryResultSchema,
  publicationWorkflowPrepareRegistryStepOutputCodec,
  type ClassifiedPublicationWorkflowFailure,
  type PublicationWorkflowOperationPhase,
  type PublicationWorkflowStepOutcome,
  type WorkshopPublicationWorkflowStepService,
  type WorkshopRegistryPublicationWorkflowStepService,
} from '@daoyuan/publication/domain';
import {
  WorkshopPublicationError,
} from '@daoyuan/publication/server/publication-error';
import {
  PublicationWorkflowBoundaryError,
  PublicationWorkflowRetryError,
} from './operation-policy';
import {
  executePublicationWorkflowOperation,
} from './step-execution';

export {
  PublicationWorkflowBoundaryError,
  PublicationWorkflowRetryError,
  PUBLICATION_WORKFLOW_STEP_RETRIES,
} from './operation-policy';

export type PublicationWorkflowOperationContext = Readonly<{
  /** The Workflow instance, reported with failures of this attempt. */
  executionId: string;
  attempt: number;
  /** The Workflow step will not retry this attempt. */
  finalAttempt: boolean;
}>;

type StepInputCodec<Data> = Readonly<{
  safeDecode: (persisted: unknown) =>
    | { success: true; data: Readonly<{ data: Data }> }
    | { success: false; error: unknown };
}>;

function decodeInput<Data>(
  codec: StepInputCodec<Data>,
  persisted: unknown,
  invalidMessage: string,
): Data {
  const parsed = codec.safeDecode(persisted);
  if (!parsed.success) {
    // The decoder issues name the rejected fields; the persisted value is not copied.
    throw new PublicationWorkflowBoundaryError(invalidMessage, { cause: parsed.error });
  }
  return parsed.data.data;
}

function claimedFence(persisted: unknown) {
  return decodeInput(
    publicationWorkflowInputCodec,
    persisted,
    'Publication Workflow execution input is invalid',
  );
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
  context: PublicationWorkflowOperationContext,
  valueSchema: z.ZodType<Value>,
  operation: () => Promise<unknown>,
): Promise<PublicationWorkflowStepOutcome<Value>> {
  const execution = await executePublicationWorkflowOperation({
    service,
    phase,
    valueSchema,
    operation,
    ...context,
  });
  if (execution.status === 'retry') {
    throw new PublicationWorkflowRetryError(
      execution.failure.safeMessage,
      execution.retryAfterMs,
    );
  }
  return execution;
}

export type PublicationWorkflowStepServices = Readonly<{
  publication: () => WorkshopPublicationWorkflowStepService;
  registryPublication: () => WorkshopRegistryPublicationWorkflowStepService;
}>;

/**
 * The operation each publication Workflow step runs, by the name a step
 * dispatches it under. Step services are resolved per operation so runtime
 * secrets stay lazy.
 */
export function createPublicationWorkflowOperations({
  publication: getWorkshopPublicationWorkflowStepService,
  registryPublication: getWorkshopRegistryPublicationWorkflowStepService,
}: PublicationWorkflowStepServices) {
  async function registerPublicationAttemptOperation(
    persisted: unknown,
    context: PublicationWorkflowOperationContext,
  ) {
    const executionFence = decodeInput(
      publicationWorkflowInputCodec,
      persisted,
      'Publication Workflow input is invalid',
    );
    const service = getWorkshopPublicationWorkflowStepService();
    const outcome = await executeOperation(
      service,
      'register_attempt',
      context,
      publicationWorkflowClaimResultSchema,
      () => service.registerAndClaimAttempt(executionFence),
    );
    return publicationWorkflowClaimStepOutputCodec.encode(outcome);
  }

  async function listUnverifiedPublicationAssetsOperation(
    persisted: unknown,
    context: PublicationWorkflowOperationContext,
  ) {
    const executionFence = claimedFence(persisted);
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

  async function publishPublicationAssetOperation(
    persisted: unknown,
    context: PublicationWorkflowOperationContext,
  ) {
    const { objectId, ...executionFence } = decodeInput(
      publicationWorkflowAssetWorkStepInputCodec,
      persisted,
      'Publication Workflow asset work input is invalid',
    );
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

  async function buildPublicationArtifactOperation(
    persisted: unknown,
    context: PublicationWorkflowOperationContext,
  ) {
    const executionFence = claimedFence(persisted);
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

  async function prepareRegistryPublicationOperation(
    persisted: unknown,
    context: PublicationWorkflowOperationContext,
  ) {
    const executionFence = claimedFence(persisted);
    const service = getWorkshopRegistryPublicationWorkflowStepService();
    const outcome = await executeOperation(
      service,
      'prepare_registry_publication',
      context,
      publicationWorkflowPrepareRegistryResultSchema,
      () => service.prepareRegistryPublication({ fence: executionFence }),
    );
    return publicationWorkflowPrepareRegistryStepOutputCodec.encode(outcome);
  }

  async function recordPublicationExecutionFailureOperation(persisted: unknown) {
    const { phase, failure, ...address } = decodeInput(
      publicationWorkflowFailureStepInputCodec,
      persisted,
      'Publication Workflow failure record is invalid',
    );
    const record = publicationWorkflowFailureRecordSchema.parse({
      address,
      phase,
      failure,
    });
    try {
      await getWorkshopPublicationWorkflowStepService().recordExecutionFailure(record);
    } catch (error) {
      if (error instanceof WorkshopPublicationError && !error.failure.retryable) {
        throw new PublicationWorkflowBoundaryError(
          'Publication failure record is already terminal', { cause: error },
        );
      }
      throw new PublicationWorkflowRetryError(
        'Publication failure status could not be persisted safely', undefined, { cause: error },
      );
    }
    return null;
  }

  return Object.freeze({
    register_attempt: registerPublicationAttemptOperation,
    list_assets: listUnverifiedPublicationAssetsOperation,
    publish_asset: publishPublicationAssetOperation,
    build_artifact: buildPublicationArtifactOperation,
    prepare_registry: prepareRegistryPublicationOperation,
    record_failure: recordPublicationExecutionFailureOperation,
  });
}

export type PublicationWorkflowOperationName = keyof ReturnType<typeof createPublicationWorkflowOperations>;
