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
  publicationWorkflowPrepareRegistryStepOutputCodec,
  publicationWorkflowPublishRegistryStepInputCodec,
  publicationWorkflowPublishRegistryStepOutputCodec,
  publicationWorkflowResultCodec,
  publicationWorkflowSealRegistryStepOutputCodec,
  PUBLICATION_ASSET_WORK_CONCURRENCY,
  type PublicationWorkflowFailurePhaseContextV1,
  type PublicationWorkflowFailureRecordStepResultDataV2,
  type PublicationWorkflowInputDataV1,
  type PublicationWorkflowPublishRegistryResult,
  type PublicationWorkflowRegistryWaitResult,
  type PublicationWorkflowResultEnvelopeV1,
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
  publishAsset(input: unknown, objectId: string): Promise<unknown>;
  buildArtifact(input: unknown): Promise<unknown>;
  prepareRegistry(input: unknown): Promise<unknown>;
  sealRegistry(input: unknown): Promise<unknown>;
  commitRegistry(input: unknown): Promise<unknown>;
  recordFailure(input: unknown): Promise<unknown>;
  waitForRegistry(retryAfterMs: number): Promise<void>;
  refreshConsumerPages(registryRequestId?: string): Promise<void>;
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

async function recordExecutionFailure(
  input: PublicationWorkflowInputDataV1,
  generation: number | null,
  phase: PublicationWorkflowFailurePhaseContextV1,
  failed: Extract<PublicationWorkflowStepOutcome<unknown>, { status: 'failed' }>,
  steps: PublicationWorkflowSteps,
): Promise<Exclude<
  PublicationWorkflowFailureRecordStepResultDataV2,
  PublicationWorkflowRegistryWaitResult
>> {
  const failureInput = publicationWorkflowFailureStepInputCodec.encode({
    ...input,
    generation,
    phase,
    failure: failed.failure,
  });
  for (;;) {
    const recorded = decodeDurableWorkflowBoundary(
      publicationWorkflowFailureRecordStepResultCodec,
      await steps.recordFailure(failureInput),
      steps,
    );
    if (recorded.status !== 'waiting') return recorded;
    await steps.waitForRegistry(recorded.retryAfterMs);
  }
}

async function publishRegistryWhenAvailable(
  input: unknown,
  steps: PublicationWorkflowSteps,
) {
  for (;;) {
    const sealed = publicationWorkflowSealRegistryStepOutputCodec.decode(
      await steps.sealRegistry(input),
    ).data;
    const published = sealed.status === 'completed'
      ? decodeDurableWorkflowBoundary(
          publicationWorkflowPublishRegistryStepOutputCodec,
          await steps.commitRegistry(input),
          steps,
        )
      : sealed;
    if (published.status !== 'waiting') return published;
    await steps.waitForRegistry(published.retryAfterMs);
  }
}

async function stopAfterRecordedFailure(
  input: PublicationWorkflowInputDataV1,
  generation: number | null,
  phase: PublicationWorkflowFailurePhaseContextV1,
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
    if (claim.value.publicationStatus === 'succeeded') {
      await steps.refreshConsumerPages();
    }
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

  const published = await publishRegistryWhenAvailable(
    publicationWorkflowPublishRegistryStepInputCodec.encode(prepared.value),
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

  await steps.refreshConsumerPages(prepared.value.registryRequestId);

  return publicationWorkflowResultCodec.encode({
    status: 'succeeded',
    releaseId: publication.releaseId,
    changed: publication.changed,
    assetObjectCount: artifact.value.assetObjectCount,
    verifiedAssetCount: artifact.value.assetObjectCount,
    artifactSha256: artifact.value.artifactSha256,
    artifactByteLength: artifact.value.byteLength,
  });
}
