import 'server-only';

import {
  type PublicationWorkflowInputDataV1,
  type PublicationWorkflowInputEnvelopeV1,
  type PublicationWorkflowResultV1,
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

async function stopAfterRecordedFailure(
  input: PublicationWorkflowInputDataV1,
  generation: number | null,
  failed: Extract<PublicationWorkflowStepOutcome<unknown>, { status: 'failed' }>,
): Promise<never> {
  await recordPublicationExecutionFailureStep(input, generation, failed.failure);
  throw new Error('Release publication failed safely');
}

/**
 * Durable orchestration only. Every database, Blob, crypto, build, validation,
 * and failure-persistence operation lives in a `use step` function.
 */
export async function releasePublicationWorkflow(
  envelope: PublicationWorkflowInputEnvelopeV1,
): Promise<PublicationWorkflowResultV1> {
  'use workflow';

  const claim = await registerPublicationAttemptStep(envelope);
  if (claim.status === 'failed') {
    return stopAfterRecordedFailure(envelope.data, null, claim);
  }
  if (claim.value.status === 'terminal') {
    return {
      status: 'terminal',
      publicationStatus: claim.value.publicationStatus,
    };
  }
  const input = envelope.data;
  const generation = claim.value.generation;

  const plan = await planPublicationObjectsStep(input, generation);
  if (plan.status === 'failed') {
    return stopAfterRecordedFailure(input, generation, plan);
  }

  const assets = await publishPublicationAssetsStep(input, generation);
  if (assets.status === 'failed') {
    return stopAfterRecordedFailure(input, generation, assets);
  }

  const artifact = await buildPublicationArtifactStep(input, generation);
  if (artifact.status === 'failed') {
    return stopAfterRecordedFailure(input, generation, artifact);
  }

  const finalized = await finalizePublicationStep(input, generation);
  if (finalized.status === 'failed') {
    return stopAfterRecordedFailure(input, generation, finalized);
  }

  return {
    status: 'succeeded',
    releaseId: finalized.value.releaseId,
    changed: finalized.value.changed,
    assetObjectCount: plan.value.assetObjectCount,
    verifiedAssetCount: assets.value.verifiedCount,
    artifactSha256: artifact.value.artifactSha256,
    artifactByteLength: artifact.value.byteLength,
  };
}
