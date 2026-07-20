import 'server-only';

import { FatalError } from 'workflow';

import {
  publicationWorkflowArtifactStepOutputCodec,
  publicationWorkflowAssetStepOutputCodec,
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
  type PublicationWorkflowFailurePhaseContextV2,
  type PublicationWorkflowFailureRecordStepResultDataV2,
  type PublicationWorkflowInputDataV1,
  type PublicationWorkflowPublishRegistryResult,
  type PublicationWorkflowResultEnvelopeV1,
  type PublicationWorkflowStepOutcome,
} from '@/modules/publication/domain';
import {
  buildPublicationArtifactStep,
  planPublicationObjectsStep,
  prepareRegistryPublicationStep,
  publishPublicationAssetsStep,
  publishRegistrySnapshotStep,
  recordPublicationExecutionFailureStep,
  registerPublicationAttemptStep,
} from './steps';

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
  throw new Error('Release publication failed safely');
}

async function recoverOrStopAfterPublishFailure(
  input: PublicationWorkflowInputDataV1,
  generation: number,
  registryRequestId: string,
  failed: Extract<PublicationWorkflowStepOutcome<unknown>, { status: 'failed' }>,
): Promise<PublicationWorkflowPublishRegistryResult> {
  const recorded = await recordExecutionFailure(input, generation, {
    owner: 'registry',
    phase: 'publish_registry_snapshot',
    registryRequestId,
  }, failed);
  if (recorded.status === 'recovered_succeeded') return recorded.value;
  throw new Error('Release publication failed safely');
}

/**
 * Durable orchestration only. Every database, Blob, crypto, build, validation,
 * and failure-persistence operation lives in a `use step` function.
 */
export async function releasePublicationWorkflow(
  persistedInput: unknown,
): Promise<PublicationWorkflowResultEnvelopeV1> {
  'use workflow';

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

  const persistedAssets: unknown = await publishPublicationAssetsStep(claimedStepInput);
  const assets = decodeDurableWorkflowBoundary(
    publicationWorkflowAssetStepOutputCodec,
    persistedAssets,
  );
  if (assets.status === 'failed') {
    return stopAfterRecordedFailure(input, generation, {
      owner: 'core',
      phase: 'publish_assets',
    }, assets);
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
    verifiedAssetCount: assets.value.verifiedCount,
    artifactSha256: artifact.value.artifactSha256,
    artifactByteLength: artifact.value.byteLength,
  });
}
