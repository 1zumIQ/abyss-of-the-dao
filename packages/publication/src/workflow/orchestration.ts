import 'server-only';

import {
  publicationWorkflowArtifactStepOutputCodec,
  publicationWorkflowAssetStepOutputCodec,
  publicationWorkflowAssetWorkStepInputCodec,
  publicationWorkflowAssetWorkStepOutputCodec,
  publicationWorkflowClaimStepOutputCodec,
  publicationWorkflowFailureStepInputCodec,
  type publicationWorkflowInputCodec,
  publicationWorkflowPrepareRegistryStepOutputCodec,
  publicationWorkflowResultCodec,
  PUBLICATION_ASSET_WORK_CONCURRENCY,
  type PublicationWorkflowOperationPhase,
  type PublicationWorkflowInputDataV1,
  type PublicationWorkflowResultEnvelope,
  type PublicationWorkflowStepOutcome,
} from '@daoyuan/publication/domain';
import * as Effect from 'effect/Effect';
import * as Exit from 'effect/Exit';
import { runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort } from '@daoyuan/effect-kit/ports';
import type { PublicationWorkflowOperationName } from './operations';
import { PublicationWorkflowTerminalError } from './terminal-error';

type DurableWorkflowBoundaryCodec<Data> = Readonly<{
  safeDecode: (persisted: unknown) =>
    | { success: true; data: Readonly<{ schemaVersion: number; data: Data }> }
    | { success: false; error: unknown };
}>;

/**
 * The durable steps the publication Workflow sequences; the App binds them to
 * its Workflow step. Workflows persists a step's result under its name, so a
 * released step name never changes.
 */
export type PublicationWorkflowSteps = Readonly<{
  /** `cause` keeps the rejected boundary's decoder issues. */
  fatal(message: string, cause?: unknown): never;
  /** Runs `operation` on `input` as the step `name`, returning its encoded output. */
  run(name: string, operation: PublicationWorkflowOperationName, input: unknown): Promise<unknown>;
  /** Sends the prepared Registry request to the Registry Queue as the step `name`. */
  handoffToRegistryQueue(name: string, registryRequestId: string): Promise<void>;
}>;

function decodeDurableWorkflowBoundary<Data>(
  codec: DurableWorkflowBoundaryCodec<Data>,
  persisted: unknown,
  steps: PublicationWorkflowSteps,
): Data {
  const decoded = codec.safeDecode(persisted);
  if (!decoded.success) {
    return steps.fatal('Publication Workflow durable boundary is invalid', decoded.error);
  }
  return decoded.data.data;
}

const stopAfterRecordedFailure = Effect.fn('publication.stop-after-recorded-failure')(function* (
  input: PublicationWorkflowInputDataV1,
  phase: PublicationWorkflowOperationPhase,
  failed: Extract<PublicationWorkflowStepOutcome<unknown>, { status: 'failed' }>,
  steps: PublicationWorkflowSteps,
): Effect.fn.Return<never, unknown> {
  yield* awaitPort(steps.run('record publication failure', 'record_failure', publicationWorkflowFailureStepInputCodec.encode({
    ...input,
    phase,
    failure: failed.failure,
  })));
  return yield* Effect.fail(new PublicationWorkflowTerminalError(phase, failed.failure));
});

export function runReleasePublicationWorkflow(
  stepInput: ReturnType<typeof publicationWorkflowInputCodec.decode>,
  steps: PublicationWorkflowSteps,
): Promise<PublicationWorkflowResultEnvelope> {
  return runPromise(Effect.gen(function* () {
    const { data: input } = stepInput;
    const claim = decodeDurableWorkflowBoundary(
      publicationWorkflowClaimStepOutputCodec,
      (yield* awaitPort(steps.run('register publication attempt', 'register_attempt', stepInput))),
      steps,
    );
    if (claim.status === 'failed') {
      return yield* stopAfterRecordedFailure(input, 'register_attempt', claim, steps);
    }
    if (claim.value.status === 'terminal') {
      return publicationWorkflowResultCodec.encode({
        status: 'terminal',
        publicationStatus: claim.value.publicationStatus,
      });
    }
    const artifact = decodeDurableWorkflowBoundary(
      publicationWorkflowArtifactStepOutputCodec,
      (yield* awaitPort(steps.run('build publication artifact', 'build_artifact', stepInput))),
      steps,
    );
    if (artifact.status === 'failed') {
      return yield* stopAfterRecordedFailure(input, 'build_artifact', artifact, steps);
    }

    const assetWork = decodeDurableWorkflowBoundary(
      publicationWorkflowAssetWorkStepOutputCodec,
      (yield* awaitPort(steps.run('list publication assets', 'list_assets', stepInput))),
      steps,
    );
    if (assetWork.status === 'failed') {
      return yield* stopAfterRecordedFailure(input, 'publish_assets', assetWork, steps);
    }
    if (assetWork.value.objectIds.length > artifact.value.assetObjectCount) {
      return steps.fatal('Publication Workflow asset work exceeds its sealed plan');
    }
    for (
      let offset = 0;
      offset < assetWork.value.objectIds.length;
      offset += PUBLICATION_ASSET_WORK_CONCURRENCY
    ) {
      const objectIds = assetWork.value.objectIds.slice(
        offset,
        offset + PUBLICATION_ASSET_WORK_CONCURRENCY,
      );
      // Every asset step of the batch settles before the first failure (in batch order) is raised.
      const assets = yield* Effect.forEach(objectIds, (objectId) => Effect.exit(Effect.gen(function* () {
        const published = yield* awaitPort(steps.run(
          `publish asset ${objectId}`,
          'publish_asset',
          publicationWorkflowAssetWorkStepInputCodec.encode({
            ...input,
            objectId,
          }),
        ));
        return decodeDurableWorkflowBoundary(publicationWorkflowAssetStepOutputCodec, published, steps);
      })), { concurrency: 'unbounded' });
      for (const asset of assets) {
        if (Exit.isFailure(asset)) return yield* Effect.failCause(asset.cause);
        if (asset.value.status === 'failed') {
          return yield* stopAfterRecordedFailure(input, 'publish_assets', asset.value, steps);
        }
      }
    }

    const prepared = decodeDurableWorkflowBoundary(
      publicationWorkflowPrepareRegistryStepOutputCodec,
      (yield* awaitPort(steps.run('prepare registry publication', 'prepare_registry', stepInput))),
      steps,
    );
    if (prepared.status === 'failed') {
      return yield* stopAfterRecordedFailure(input, 'prepare_registry_publication', prepared, steps);
    }
    yield* awaitPort(steps.handoffToRegistryQueue('send publication to Registry Queue', prepared.value.registryRequestId));
    return publicationWorkflowResultCodec.encode({
      status: 'handed_off',
      registryRequestId: prepared.value.registryRequestId,
    });
  }));
}
