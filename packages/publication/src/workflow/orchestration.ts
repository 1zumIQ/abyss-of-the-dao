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

async function stopAfterRecordedFailure(
  input: PublicationWorkflowInputDataV1,
  phase: PublicationWorkflowOperationPhase,
  failed: Extract<PublicationWorkflowStepOutcome<unknown>, { status: 'failed' }>,
  steps: PublicationWorkflowSteps,
): Promise<never> {
  await steps.run('record publication failure', 'record_failure', publicationWorkflowFailureStepInputCodec.encode({
    ...input,
    phase,
    failure: failed.failure,
  }));
  throw new PublicationWorkflowTerminalError(phase, failed.failure);
}

export async function runReleasePublicationWorkflow(
  stepInput: ReturnType<typeof publicationWorkflowInputCodec.decode>,
  steps: PublicationWorkflowSteps,
): Promise<PublicationWorkflowResultEnvelope> {
  const { data: input } = stepInput;
  const claim = decodeDurableWorkflowBoundary(
    publicationWorkflowClaimStepOutputCodec,
    await steps.run('register publication attempt', 'register_attempt', stepInput),
    steps,
  );
  if (claim.status === 'failed') {
    return stopAfterRecordedFailure(input, 'register_attempt', claim, steps);
  }
  if (claim.value.status === 'terminal') {
    return publicationWorkflowResultCodec.encode({
      status: 'terminal',
      publicationStatus: claim.value.publicationStatus,
    });
  }
  const artifact = decodeDurableWorkflowBoundary(
    publicationWorkflowArtifactStepOutputCodec,
    await steps.run('build publication artifact', 'build_artifact', stepInput),
    steps,
  );
  if (artifact.status === 'failed') {
    return stopAfterRecordedFailure(input, 'build_artifact', artifact, steps);
  }

  const assetWork = decodeDurableWorkflowBoundary(
    publicationWorkflowAssetWorkStepOutputCodec,
    await steps.run('list publication assets', 'list_assets', stepInput),
    steps,
  );
  if (assetWork.status === 'failed') {
    return stopAfterRecordedFailure(input, 'publish_assets', assetWork, steps);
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
    const assets = await Promise.allSettled(objectIds.map(async (objectId) => (
      decodeDurableWorkflowBoundary(
        publicationWorkflowAssetStepOutputCodec,
        await steps.run(
          `publish asset ${objectId}`,
          'publish_asset',
          publicationWorkflowAssetWorkStepInputCodec.encode({
            ...input,
            objectId,
          }),
        ),
        steps,
      )
    )));
    for (const asset of assets) {
      if (asset.status === 'rejected') throw asset.reason;
      if (asset.value.status === 'failed') {
        return stopAfterRecordedFailure(input, 'publish_assets', asset.value, steps);
      }
    }
  }

  const prepared = decodeDurableWorkflowBoundary(
    publicationWorkflowPrepareRegistryStepOutputCodec,
    await steps.run('prepare registry publication', 'prepare_registry', stepInput),
    steps,
  );
  if (prepared.status === 'failed') {
    return stopAfterRecordedFailure(input, 'prepare_registry_publication', prepared, steps);
  }
  await steps.handoffToRegistryQueue('send publication to Registry Queue', prepared.value.registryRequestId);
  return publicationWorkflowResultCodec.encode({
    status: 'handed_off',
    registryRequestId: prepared.value.registryRequestId,
  });
}
