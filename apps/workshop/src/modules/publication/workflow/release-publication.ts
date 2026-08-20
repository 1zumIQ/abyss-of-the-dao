import 'server-only';

import { FatalError } from 'workflow';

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
import { markWorkshopErrorReported } from '@/platform/observability';
import { projectPublicationWorkflowTerminalError } from './terminal-error';
import {
  buildPublicationArtifactStep,
  listUnverifiedPublicationAssetsStep,
  planPublicationObjectsStep,
  prepareRegistryPublicationStep,
  publishPublicationAssetStep,
  publishRegistrySnapshotStep,
  recordPublicationExecutionFailureStep,
  registerPublicationAttemptStep,
  reportPublicationWorkflowTerminalFailureStep,
} from './steps';
import {
  PublicationWorkflowTerminalError,
} from './terminal-error';

type DurableWorkflowBoundaryCodec<Data> = Readonly<{
  safeDecode: (persisted: unknown) =>
    | { success: true; data: Readonly<{ schemaVersion: number; data: Data }> }
    | { success: false };
}>;

function decodeDurableWorkflowBoundary<Data>(
  codec: DurableWorkflowBoundaryCodec<Data>,
  persisted: unknown,
): Data {
  const decoded = codec.safeDecode(persisted);
  if (!decoded.success) {
    throw new FatalError('Publication Workflow durable boundary is invalid');
  }
  return decoded.data.data;
}

async function recordExecutionFailure(
  input: PublicationWorkflowInputDataV1,
  generation: number | null,
  phase: PublicationWorkflowFailurePhaseContextV2,
  failed: Extract<PublicationWorkflowStepOutcome<unknown>, { status: 'failed' }>,
): Promise<PublicationWorkflowFailureRecordStepResultDataV2> {
  const persisted: unknown = await recordPublicationExecutionFailureStep(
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
  );
}

async function stopAfterRecordedFailure(
  input: PublicationWorkflowInputDataV1,
  generation: number | null,
  phase: PublicationWorkflowFailurePhaseContextV2,
  failed: Extract<PublicationWorkflowStepOutcome<unknown>, { status: 'failed' }>,
): Promise<never> {
  const recorded = await recordExecutionFailure(input, generation, phase, failed);
  if (recorded.status === 'recovered_succeeded') {
    throw new FatalError('Publication failure recovery is invalid for this phase');
  }
  throw new PublicationWorkflowTerminalError(phase, failed.failure);
}

async function recoverOrStopAfterPublishFailure(
  input: PublicationWorkflowInputDataV1,
  generation: number,
  registryRequestId: string,
  failed: Extract<PublicationWorkflowStepOutcome<unknown>, { status: 'failed' }>,
): Promise<PublicationWorkflowPublishRegistryResult> {
  const phase = {
    owner: 'registry',
    phase: 'publish_registry_snapshot',
    registryRequestId,
  } as const;
  const recorded = await recordExecutionFailure(input, generation, phase, failed);
  if (recorded.status === 'recovered_succeeded') return recorded.value;
  throw new PublicationWorkflowTerminalError(phase, failed.failure);
}

/**
 * WDK requires statically visible step calls. Cloudflare reuses the matching
 * provider-neutral orchestration, while this historical adapter stays direct.
 */
export async function releasePublicationWorkflow(
  persistedInput: unknown,
): Promise<PublicationWorkflowResultEnvelopeV1> {
  'use workflow';

  try {
  const input = decodeDurableWorkflowBoundary(
    publicationWorkflowInputCodec,
    persistedInput,
  );
  const persistedClaim: unknown = await registerPublicationAttemptStep(
    publicationWorkflowInputCodec.encode(input),
  );
  const claim = decodeDurableWorkflowBoundary(
    publicationWorkflowClaimStepOutputCodec,
    persistedClaim,
  );
  if (claim.status === 'failed') {
    return stopAfterRecordedFailure(input, null, {
      owner: 'core',
      phase: 'register_attempt',
    }, claim);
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

  const persistedPlan: unknown = await planPublicationObjectsStep(claimedStepInput);
  const plan = decodeDurableWorkflowBoundary(
    publicationWorkflowPlanStepOutputCodec,
    persistedPlan,
  );
  if (plan.status === 'failed') {
    return stopAfterRecordedFailure(input, generation, {
      owner: 'core',
      phase: 'plan_objects',
    }, plan);
  }

  const persistedArtifact: unknown = await buildPublicationArtifactStep(claimedStepInput);
  const artifact = decodeDurableWorkflowBoundary(
    publicationWorkflowArtifactStepOutputCodec,
    persistedArtifact,
  );
  if (artifact.status === 'failed') {
    return stopAfterRecordedFailure(input, generation, {
      owner: 'core',
      phase: 'build_artifact',
    }, artifact);
  }

  const persistedAssetWork: unknown = await listUnverifiedPublicationAssetsStep(
    claimedStepInput,
  );
  const assetWork = decodeDurableWorkflowBoundary(
    publicationWorkflowAssetWorkStepOutputCodec,
    persistedAssetWork,
  );
  if (assetWork.status === 'failed') {
    return stopAfterRecordedFailure(input, generation, {
      owner: 'core',
      phase: 'publish_assets',
    }, assetWork);
  }
  if (assetWork.value.objectIds.length > plan.value.assetObjectCount) {
    throw new FatalError('Publication Workflow asset work exceeds its sealed plan');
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
    const persistedAssets: unknown[] = await Promise.all(objectIds.map(
      (objectId) => publishPublicationAssetStep(
        publicationWorkflowAssetWorkStepInputCodec.encode({
          ...input,
          generation,
          objectId,
        }),
      ),
    ));
    const assets = persistedAssets.map((persisted) => (
      decodeDurableWorkflowBoundary(
        publicationWorkflowAssetStepOutputCodec,
        persisted,
      )
    ));
    const failed = assets.find((asset) => asset.status === 'failed');
    if (failed?.status === 'failed') {
      return stopAfterRecordedFailure(input, generation, {
        owner: 'core',
        phase: 'publish_assets',
      }, failed);
    }
  }

  const persistedPrepared: unknown = await prepareRegistryPublicationStep(
    claimedStepInput,
  );
  const prepared = decodeDurableWorkflowBoundary(
    publicationWorkflowPrepareRegistryStepOutputCodec,
    persistedPrepared,
  );
  if (prepared.status === 'failed') {
    return stopAfterRecordedFailure(input, generation, {
      owner: 'registry',
      phase: 'prepare_registry_publication',
      registryRequestId: null,
    }, prepared);
  }
  if (
    prepared.value.fence.releasePublicationId !== input.releasePublicationId
    || prepared.value.fence.attemptId !== input.attemptId
    || prepared.value.fence.generation !== generation
  ) {
    throw new FatalError('Registry publication preparation fence is invalid');
  }

  const publishInput = publicationWorkflowPublishRegistryStepInputCodec.encode(
    prepared.value,
  );
  const persistedPublished: unknown = await publishRegistrySnapshotStep(publishInput);
  const published = decodeDurableWorkflowBoundary(
    publicationWorkflowPublishRegistryStepOutputCodec,
    persistedPublished,
  );
  const publication = published.status === 'failed'
    ? await recoverOrStopAfterPublishFailure(
        input,
        generation,
        prepared.value.registryRequestId,
        published,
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
  } catch (error) {
    try {
      const reported = await reportPublicationWorkflowTerminalFailureStep(
        projectPublicationWorkflowTerminalError(error),
      );
      if (reported) markWorkshopErrorReported(error, 'error');
    } catch {
      // The framework remains the fallback owner if the reporting step fails.
    }
    throw error;
  }
}
