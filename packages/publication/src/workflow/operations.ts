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
import * as Effect from 'effect/Effect';
import { portStep, promiseFunction } from '@daoyuan/effect-kit/ports';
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
  /** The release publication, when the run's durable input names one. */
  workItemId?: string;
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

function executeOperation<Value, Phase extends PublicationWorkflowOperationPhase>(
  service: FailureClassifier<Phase>,
  phase: Phase,
  context: PublicationWorkflowOperationContext,
  valueSchema: z.ZodType<Value>,
  operation: () => Promise<unknown>,
): Effect.Effect<PublicationWorkflowStepOutcome<Value>, PublicationWorkflowRetryError> {
  return executePublicationWorkflowOperation({
    service,
    phase,
    valueSchema,
    operation,
    ...context,
  }).pipe(Effect.flatMap((execution) => execution.status === 'retry'
    ? Effect.fail(new PublicationWorkflowRetryError(
        execution.failure.safeMessage,
        execution.retryAfterMs,
        { cause: execution.cause },
      ))
    : Effect.succeed(execution)));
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
  const registerPublicationAttemptOperation = Effect.fn('publication.register-publication-attempt-operation')(function* (
    persisted: unknown,
    context: PublicationWorkflowOperationContext,
  ) {
    const executionFence = decodeInput(
      publicationWorkflowInputCodec,
      persisted,
      'Publication Workflow input is invalid',
    );
    const service = getWorkshopPublicationWorkflowStepService();
    const outcome = yield* executeOperation(
      service,
      'register_attempt',
      context,
      publicationWorkflowClaimResultSchema,
      () => service.registerAndClaimAttempt(executionFence),
    );
    return publicationWorkflowClaimStepOutputCodec.encode(outcome);
  });

  const listUnverifiedPublicationAssetsOperation = Effect.fn('publication.list-unverified-publication-assets-operation')(function* (
    persisted: unknown,
    context: PublicationWorkflowOperationContext,
  ) {
    const executionFence = claimedFence(persisted);
    const service = getWorkshopPublicationWorkflowStepService();
    const outcome = yield* executeOperation(
      service,
      'publish_assets',
      context,
      publicationWorkflowAssetWorkResultSchema,
      () => service.listUnverifiedAssetObjectIds(executionFence),
    );
    return publicationWorkflowAssetWorkStepOutputCodec.encode(outcome);
  });

  const publishPublicationAssetOperation = Effect.fn('publication.publish-publication-asset-operation')(function* (
    persisted: unknown,
    context: PublicationWorkflowOperationContext,
  ) {
    const { objectId, ...executionFence } = decodeInput(
      publicationWorkflowAssetWorkStepInputCodec,
      persisted,
      'Publication Workflow asset work input is invalid',
    );
    const service = getWorkshopPublicationWorkflowStepService();
    const outcome = yield* executeOperation(
      service,
      'publish_assets',
      context,
      publicationWorkflowAssetResultSchema,
      () => service.publishAsset(executionFence, objectId),
    );
    return publicationWorkflowAssetStepOutputCodec.encode(outcome);
  });

  const buildPublicationArtifactOperation = Effect.fn('publication.build-publication-artifact-operation')(function* (
    persisted: unknown,
    context: PublicationWorkflowOperationContext,
  ) {
    const executionFence = claimedFence(persisted);
    const service = getWorkshopPublicationWorkflowStepService();
    const outcome = yield* executeOperation(
      service,
      'build_artifact',
      context,
      publicationWorkflowArtifactResultSchema,
      () => service.buildAndPublishArtifact(executionFence),
    );
    return publicationWorkflowArtifactStepOutputCodec.encode(outcome);
  });

  const prepareRegistryPublicationOperation = Effect.fn('publication.prepare-registry-publication-operation')(function* (
    persisted: unknown,
    context: PublicationWorkflowOperationContext,
  ) {
    const executionFence = claimedFence(persisted);
    const service = getWorkshopRegistryPublicationWorkflowStepService();
    const outcome = yield* executeOperation(
      service,
      'prepare_registry_publication',
      context,
      publicationWorkflowPrepareRegistryResultSchema,
      () => service.prepareRegistryPublication({ fence: executionFence }),
    );
    return publicationWorkflowPrepareRegistryStepOutputCodec.encode(outcome);
  });

  const recordPublicationExecutionFailureOperation = Effect.fn('publication.record-publication-execution-failure-operation')(function* (persisted: unknown) {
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
    yield* portStep(() => getWorkshopPublicationWorkflowStepService().recordExecutionFailure(record)).pipe(
      Effect.mapError((error) => error instanceof WorkshopPublicationError && !error.failure.retryable
        ? new PublicationWorkflowBoundaryError(
            'Publication failure record is already terminal', { cause: error },
          )
        : new PublicationWorkflowRetryError(
            'Publication failure status could not be persisted safely', undefined, { cause: error },
          )),
    );
    return null;
  });

  return Object.freeze({
    register_attempt: promiseFunction(registerPublicationAttemptOperation),
    list_assets: promiseFunction(listUnverifiedPublicationAssetsOperation),
    publish_asset: promiseFunction(publishPublicationAssetOperation),
    build_artifact: promiseFunction(buildPublicationArtifactOperation),
    prepare_registry: promiseFunction(prepareRegistryPublicationOperation),
    record_failure: promiseFunction(recordPublicationExecutionFailureOperation),
  });
}

export type PublicationWorkflowOperationName = keyof ReturnType<typeof createPublicationWorkflowOperations>;
