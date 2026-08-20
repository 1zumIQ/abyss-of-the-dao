import 'server-only';

import {
  publicationWorkflowArtifactStepOutputCodec,
  publicationWorkflowAssetStepOutputCodec,
  publicationWorkflowAssetWorkStepInputCodec,
  publicationWorkflowAssetWorkStepOutputCodec,
  publicationWorkflowClaimedStepInputCodec,
  publicationWorkflowClaimStepOutputCodec,
  publicationWorkflowFailureRecordStepResultCodec,
  publicationWorkflowFailureStepInputCodec,
  publicationWorkflowInputCodec,
  publicationWorkflowPlanStepOutputCodec,
  publicationWorkflowPrepareRegistryStepOutputCodec,
  publicationWorkflowPublishRegistryStepInputCodec,
  publicationWorkflowPublishRegistryStepOutputCodec,
  publicationWorkflowResultCodec,
  PUBLICATION_ASSET_WORK_CONCURRENCY,
  type PublicationWorkflowFailurePhaseContextV2,
  type PublicationWorkflowFailureRecordStepResultDataV2,
  type PublicationWorkflowInputDataV1,
  type PublicationWorkflowPublishRegistryResult,
  type PublicationWorkflowResultEnvelopeV1,
  type PublicationWorkflowStepOutcome,
} from '@/modules/publication/domain';
import { PublicationWorkflowTerminalError } from './terminal-error';

type DurableWorkflowBoundaryCodec<Data> = Readonly<{
  safeDecode: (persisted: unknown) =>
    | { success: true; data: Readonly<{ schemaVersion: number; data: Data }> }
    | { success: false };
}>;

export type PublicationWorkflowSteps = Readonly<{
  fatal(message: string): never;
  registerAttempt(input: unknown): Promise<unknown>;
  planObjects(input: unknown): Promise<unknown>;
  listAssets(input: unknown): Promise<unknown>;
  publishAsset(input: unknown, objectId: string): Promise<unknown>;
  buildArtifact(input: unknown): Promise<unknown>;
  prepareRegistry(input: unknown): Promise<unknown>;
  publishRegistry(input: unknown): Promise<unknown>;
  recordFailure(input: unknown): Promise<unknown>;
}>;

function decodeDurableWorkflowBoundary<Data>(
  codec: DurableWorkflowBoundaryCodec<Data>,
  persisted: unknown,
  steps: PublicationWorkflowSteps,
): Data {
  const decoded = codec.safeDecode(persisted);
  if (!decoded.success) {
    return steps.fatal('Publication Workflow durable boundary is invalid');
  }
  return decoded.data.data;
}

async function recordExecutionFailure(
  input: PublicationWorkflowInputDataV1,
  generation: number | null,
  phase: PublicationWorkflowFailurePhaseContextV2,
  failed: Extract<PublicationWorkflowStepOutcome<unknown>, { status: 'failed' }>,
  steps: PublicationWorkflowSteps,
): Promise<PublicationWorkflowFailureRecordStepResultDataV2> {
  const persisted = await steps.recordFailure(
    publicationWorkflowFailureStepInputCodec.encode({
      ...input,
      generation,
      phase,
      failure: failed.failure,
    }),
  );
  return decodeDurableWorkflowBoundary(
    publicationWorkflowFailureRecordStepResultCodec,
    persisted,
    steps,
  );
}

async function stopAfterRecordedFailure(
  input: PublicationWorkflowInputDataV1,
  generation: number | null,
  phase: PublicationWorkflowFailurePhaseContextV2,
  failed: Extract<PublicationWorkflowStepOutcome<unknown>, { status: 'failed' }>,
  steps: PublicationWorkflowSteps,
): Promise<never> {
  const recorded = await recordExecutionFailure(
    input,
    generation,
    phase,
    failed,
    steps,
  );
  if (recorded.status === 'recovered_succeeded') {
    return steps.fatal('Publication failure recovery is invalid for this phase');
  }
  throw new PublicationWorkflowTerminalError(phase, failed.failure);
}

async function recoverOrStopAfterPublishFailure(
  input: PublicationWorkflowInputDataV1,
  generation: number,
  registryRequestId: string,
  failed: Extract<PublicationWorkflowStepOutcome<unknown>, { status: 'failed' }>,
  steps: PublicationWorkflowSteps,
): Promise<PublicationWorkflowPublishRegistryResult> {
  const phase = {
    owner: 'registry',
    phase: 'publish_registry_snapshot',
    registryRequestId,
  } as const;
  const recorded = await recordExecutionFailure(
    input,
    generation,
    phase,
    failed,
    steps,
  );
  if (recorded.status === 'recovered_succeeded') return recorded.value;
  throw new PublicationWorkflowTerminalError(phase, failed.failure);
}

export async function runReleasePublicationWorkflow(
  persistedInput: unknown,
  steps: PublicationWorkflowSteps,
): Promise<PublicationWorkflowResultEnvelopeV1> {
  const input = decodeDurableWorkflowBoundary(
    publicationWorkflowInputCodec,
    persistedInput,
    steps,
  );
  const claim = decodeDurableWorkflowBoundary(
    publicationWorkflowClaimStepOutputCodec,
    await steps.registerAttempt(publicationWorkflowInputCodec.encode(input)),
    steps,
  );
  if (claim.status === 'failed') {
    return stopAfterRecordedFailure(input, null, {
      owner: 'core',
      phase: 'register_attempt',
    }, claim, steps);
  }
  if (claim.value.status === 'terminal') {
    return publicationWorkflowResultCodec.encode({
      status: 'terminal',
      publicationStatus: claim.value.publicationStatus,
    });
  }
  const generation = claim.value.generation;
  const claimedStepInput = publicationWorkflowClaimedStepInputCodec.encode({
    ...input,
    generation,
  });

  const plan = decodeDurableWorkflowBoundary(
    publicationWorkflowPlanStepOutputCodec,
    await steps.planObjects(claimedStepInput),
    steps,
  );
  if (plan.status === 'failed') {
    return stopAfterRecordedFailure(input, generation, {
      owner: 'core',
      phase: 'plan_objects',
    }, plan, steps);
  }

  const artifact = decodeDurableWorkflowBoundary(
    publicationWorkflowArtifactStepOutputCodec,
    await steps.buildArtifact(claimedStepInput),
    steps,
  );
  if (artifact.status === 'failed') {
    return stopAfterRecordedFailure(input, generation, {
      owner: 'core',
      phase: 'build_artifact',
    }, artifact, steps);
  }

  const assetWork = decodeDurableWorkflowBoundary(
    publicationWorkflowAssetWorkStepOutputCodec,
    await steps.listAssets(claimedStepInput),
    steps,
  );
  if (assetWork.status === 'failed') {
    return stopAfterRecordedFailure(input, generation, {
      owner: 'core',
      phase: 'publish_assets',
    }, assetWork, steps);
  }
  if (assetWork.value.objectIds.length > plan.value.assetObjectCount) {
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
    const assets = await Promise.all(objectIds.map(async (objectId) => (
      decodeDurableWorkflowBoundary(
        publicationWorkflowAssetStepOutputCodec,
        await steps.publishAsset(
          publicationWorkflowAssetWorkStepInputCodec.encode({
            ...input,
            generation,
            objectId,
          }),
          objectId,
        ),
        steps,
      )
    )));
    const failed = assets.find((asset) => asset.status === 'failed');
    if (failed?.status === 'failed') {
      return stopAfterRecordedFailure(input, generation, {
        owner: 'core',
        phase: 'publish_assets',
      }, failed, steps);
    }
  }

  const prepared = decodeDurableWorkflowBoundary(
    publicationWorkflowPrepareRegistryStepOutputCodec,
    await steps.prepareRegistry(claimedStepInput),
    steps,
  );
  if (prepared.status === 'failed') {
    return stopAfterRecordedFailure(input, generation, {
      owner: 'registry',
      phase: 'prepare_registry_publication',
      registryRequestId: null,
    }, prepared, steps);
  }
  if (
    prepared.value.fence.releasePublicationId !== input.releasePublicationId
    || prepared.value.fence.attemptId !== input.attemptId
    || prepared.value.fence.generation !== generation
  ) {
    return steps.fatal('Registry publication preparation fence is invalid');
  }

  const published = decodeDurableWorkflowBoundary(
    publicationWorkflowPublishRegistryStepOutputCodec,
    await steps.publishRegistry(
      publicationWorkflowPublishRegistryStepInputCodec.encode(prepared.value),
    ),
    steps,
  );
  const publication = published.status === 'failed'
    ? await recoverOrStopAfterPublishFailure(
        input,
        generation,
        prepared.value.registryRequestId,
        published,
        steps,
      )
    : published.value;

  return publicationWorkflowResultCodec.encode({
    status: 'succeeded',
    releaseId: publication.releaseId,
    changed: publication.changed,
    assetObjectCount: plan.value.assetObjectCount,
    verifiedAssetCount: plan.value.assetObjectCount,
    artifactSha256: artifact.value.artifactSha256,
    artifactByteLength: artifact.value.byteLength,
  });
}
