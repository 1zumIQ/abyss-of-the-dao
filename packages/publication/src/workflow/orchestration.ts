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
import { PublicationWorkflowTerminalError } from './terminal-error';

type DurableWorkflowBoundaryCodec<Data> = Readonly<{
  safeDecode: (persisted: unknown) =>
    | { success: true; data: Readonly<{ schemaVersion: number; data: Data }> }
    | { success: false; error: unknown };
}>;

export type PublicationWorkflowSteps = Readonly<{
  /** `cause` keeps the rejected boundary's decoder issues. */
  fatal(message: string, cause?: unknown): never;
  registerAttempt(input: unknown): Promise<unknown>;
  listAssets(input: unknown): Promise<unknown>;
  publishAsset(input: ReturnType<typeof publicationWorkflowAssetWorkStepInputCodec.encode>): Promise<unknown>;
  buildArtifact(input: unknown): Promise<unknown>;
  prepareRegistry(input: unknown): Promise<unknown>;
  handoffToRegistryQueue(registryRequestId: string): Promise<void>;
  recordFailure(input: unknown): Promise<unknown>;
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
  await steps.recordFailure(publicationWorkflowFailureStepInputCodec.encode({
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
    await steps.registerAttempt(stepInput),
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
    await steps.buildArtifact(stepInput),
    steps,
  );
  if (artifact.status === 'failed') {
    return stopAfterRecordedFailure(input, 'build_artifact', artifact, steps);
  }

  const assetWork = decodeDurableWorkflowBoundary(
    publicationWorkflowAssetWorkStepOutputCodec,
    await steps.listAssets(stepInput),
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
        await steps.publishAsset(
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
    await steps.prepareRegistry(stepInput),
    steps,
  );
  if (prepared.status === 'failed') {
    return stopAfterRecordedFailure(input, 'prepare_registry_publication', prepared, steps);
  }
  await steps.handoffToRegistryQueue(prepared.value.registryRequestId);
  return publicationWorkflowResultCodec.encode({
    status: 'handed_off',
    registryRequestId: prepared.value.registryRequestId,
  });
}
