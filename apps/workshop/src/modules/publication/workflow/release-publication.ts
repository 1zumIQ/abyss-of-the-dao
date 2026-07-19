import 'server-only';

import { FatalError } from 'workflow';

import {
  publicationWorkflowArtifactStepOutputCodec,
  publicationWorkflowAssetStepOutputCodec,
  publicationWorkflowClaimedStepInputCodec,
  publicationWorkflowClaimStepOutputCodec,
  publicationWorkflowFailureRecordStepResultCodec,
  publicationWorkflowFailureStepInputCodec,
  publicationWorkflowFinalizeStepOutputCodec,
  publicationWorkflowInputCodec,
  publicationWorkflowPlanStepOutputCodec,
  publicationWorkflowResultCodec,
  type PublicationWorkflowInputDataV1,
  type PublicationWorkflowResultEnvelopeV1,
  type PublicationWorkflowStepOutcome,
} from '@/modules/publication/domain';
import {
  buildPublicationArtifactStep,
  finalizePublicationStep,
  planPublicationObjectsStep,
  publishPublicationAssetsStep,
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

async function stopAfterRecordedFailure(
  input: PublicationWorkflowInputDataV1,
  generation: number | null,
  failed: Extract<PublicationWorkflowStepOutcome<unknown>, { status: 'failed' }>,
): Promise<never> {
  const persisted: unknown = await recordPublicationExecutionFailureStep(
    publicationWorkflowFailureStepInputCodec.encode({
      ...input,
      generation,
      failure: failed.failure,
    }),
  );
  decodeDurableWorkflowBoundary(
    publicationWorkflowFailureRecordStepResultCodec,
    persisted,
  );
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
    return stopAfterRecordedFailure(input, null, claim);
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
    return stopAfterRecordedFailure(input, generation, plan);
  }

  const persistedAssets: unknown = await publishPublicationAssetsStep(claimedStepInput);
  const assets = decodeDurableWorkflowBoundary(
    publicationWorkflowAssetStepOutputCodec,
    persistedAssets,
  );
  if (assets.status === 'failed') {
    return stopAfterRecordedFailure(input, generation, assets);
  }

  const persistedArtifact: unknown = await buildPublicationArtifactStep(claimedStepInput);
  const artifact = decodeDurableWorkflowBoundary(
    publicationWorkflowArtifactStepOutputCodec,
    persistedArtifact,
  );
  if (artifact.status === 'failed') {
    return stopAfterRecordedFailure(input, generation, artifact);
  }

  const persistedFinalized: unknown = await finalizePublicationStep(claimedStepInput);
  const finalized = decodeDurableWorkflowBoundary(
    publicationWorkflowFinalizeStepOutputCodec,
    persistedFinalized,
  );
  if (finalized.status === 'failed') {
    return stopAfterRecordedFailure(input, generation, finalized);
  }

  return publicationWorkflowResultCodec.encode({
    status: 'succeeded',
    releaseId: finalized.value.releaseId,
    changed: finalized.value.changed,
    assetObjectCount: plan.value.assetObjectCount,
    verifiedAssetCount: assets.value.verifiedCount,
    artifactSha256: artifact.value.artifactSha256,
    artifactByteLength: artifact.value.byteLength,
  });
}
