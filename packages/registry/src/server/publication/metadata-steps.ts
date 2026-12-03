import 'server-only';

import {
  registrySnapshotPublicationSourceCodec,
} from '@daoyuan/registry/domain/snapshot-publication';

import { composeRegistryIndexPublicationV1 } from './index-composer';
import {
  createRegistryCardManifestSetV1,
  revalidateQueuedCardManifestDrift,
  type RegistryMaintenanceBaseV1,
  type RegistryMaintenancePreparationInputV1,
  type RegistryMaintenancePreparedRequestV1,
} from './maintenance';
import type {
  RegistryMetadataPublicationRequestKind,
  RegistryQueueWriteResult,
} from './metadata-queue';
import {
  type RegistryPublicationRequestRead,
} from './persistence';
import type { RegistryPublicationContext } from './publication-context';
import {
  classifyRegistryPublicationFailure,
  registryFailureEnvelope,
  serviceError,
  type RegistryExecutionPhase,
} from './service-failure';
import type {
  RegistrySnapshotWriter,
} from './snapshot-writer';
import {
  exactCanonical,
  type VerifiedRegistryReader,
} from './verified-current';

function nextMaintenanceRetryIncarnation(
  request: RegistryPublicationRequestRead,
  visitedRequestIds: Set<string>,
): string {
  if (request.failure?.data.retryable !== true) {
    throw serviceError(
      'REGISTRY_MAINTENANCE_TERMINAL_FAILURE',
      'finalization',
      false,
      'Registry maintenance stopped after a non-retryable failure',
    );
  }
  if (visitedRequestIds.has(request.requestId)) {
    throw serviceError(
      'REGISTRY_MAINTENANCE_REQUEST_DIVERGED',
      'source_integrity',
      false,
      'Registry maintenance retry lineage is invalid',
    );
  }
  visitedRequestIds.add(request.requestId);
  return request.requestId;
}

/** Metadata queue draining, descriptor renewal and maintenance request preparation. */
export function createRegistryMetadataPublicationSteps<Transaction>(
  context: RegistryPublicationContext<Transaction>,
  reader: VerifiedRegistryReader<Transaction>,
  writer: RegistrySnapshotWriter<Transaction>,
) {
  const {
    registryPersistence,
    runTransaction,
    blobPlatform,
    signingKeys,
    publicationBusiness,
    generateId,
    loadCardManifests,
  } = context;
  const { readVerifiedCurrentOrEmpty, verifyDurableHeadPointer } = reader;
  const {
    loadCompositionBase,
    projectOpeningDirectory,
    planAndSealRegistrySnapshot,
    switchPointerAndFinalize,
  } = writer;

  async function readMaintenanceBase(): Promise<RegistryMaintenanceBaseV1> {
    const current = await readVerifiedCurrentOrEmpty();
    if (current.kind === 'empty') return current;
    return Object.freeze({
      kind: 'current',
      descriptor: current.pointer.descriptor,
      descriptorHash: current.pointer.descriptorHash,
      verifiedIndex: current.verifiedIndex,
    });
  }

  async function prepareMaintenanceRequest(
    input: RegistryMaintenancePreparationInputV1,
  ): Promise<RegistryMaintenancePreparedRequestV1> {
    const sourceEnvelope = registrySnapshotPublicationSourceCodec.decode(
      input.sourceEnvelope,
    );
    const decodedSource = sourceEnvelope.data;
    if (decodedSource.kind === 'release_published') {
      throw serviceError(
        'REGISTRY_MAINTENANCE_REQUEST_INVALID',
        'source_integrity',
        false,
        'Registry maintenance cannot prepare a release-owned request',
      );
    }
    return runTransaction(async (transaction) => {
      let retryIncarnation = 'initial';
      const visitedRequestIds = new Set<string>();
      for (;;) {
        const idempotencyKey = `${input.idempotencyPrefix}:retry:${retryIncarnation}`;
        if (idempotencyKey.length > 255) {
          throw serviceError(
            'REGISTRY_MAINTENANCE_REQUEST_INVALID',
            'source_integrity',
            false,
            'Registry maintenance request identity is invalid',
          );
        }
        const existing = await registryPersistence.readRequestByIdempotencyKey(
          transaction,
          { environment: blobPlatform.environment, idempotencyKey },
        );
        if (existing !== null && (
          existing.trustDomain !== signingKeys.trustDomain
          || existing.kind !== decodedSource.kind
          || existing.sourceChangedAt !== input.sourceChangedAt
          || !exactCanonical(existing.source, decodedSource)
        )) {
          throw serviceError(
            'REGISTRY_MAINTENANCE_REQUEST_DIVERGED',
            'source_integrity',
            false,
            'Registry maintenance request identity has different frozen facts',
          );
        }

        const request = existing ?? (await registryPersistence.prepareRequest(transaction, {
          requestId: generateId(),
          environment: blobPlatform.environment,
          trustDomain: signingKeys.trustDomain,
          idempotencyKey,
          sourceChangedAt: input.sourceChangedAt,
          sourceEnvelope,
          expectedHeadDescriptorHash: input.expectedHeadDescriptorHash,
        })).request;
        if (request.status !== 'failed') {
          return Object.freeze({
            requestId: request.requestId,
            kind: request.kind as RegistryMetadataPublicationRequestKind,
            status: request.status,
          });
        }
        retryIncarnation = nextMaintenanceRetryIncarnation(request, visitedRequestIds);
      }
    });
  }

  async function publishMetadataRequest(
    request: RegistryPublicationRequestRead,
  ): Promise<RegistryQueueWriteResult> {
    const { requestId, kind, source } = request;
    if (kind === 'release_published') {
      throw serviceError('REGISTRY_METADATA_REQUEST_INVALID', 'source_integrity', false,
        'A release request must use Publication finalization');
    }
    let manifestTarget: ReturnType<typeof createRegistryCardManifestSetV1> | undefined;

    function readManifestTarget() {
      if (source.kind !== 'card_manifests_changed') return undefined;
      return manifestTarget ??= createRegistryCardManifestSetV1(source.cardManifests);
    }

    async function isSuperseded(): Promise<boolean> {
      if (source.kind === 'snapshot_renewal') {
        return runTransaction(async transaction => {
          const head = await registryPersistence.readHead(transaction, request.environment);
          if (head?.indexSha256 !== source.indexIdentity.sha256) return true;
          const snapshot = await registryPersistence.readSnapshot(transaction, head.snapshotId);
          if (snapshot?.descriptor === null || snapshot?.descriptor === undefined) {
            throw serviceError('REGISTRY_HEAD_INVALID', 'source_integrity', false, 'Registry head descriptor is missing');
          }
          return snapshot.descriptor.createdAt !== request.sourceChangedAt;
        });
      }
      const target = readManifestTarget();
      if (target !== undefined) {
        return createRegistryCardManifestSetV1(await loadCardManifests()).hash !== target.hash;
      }
      return runTransaction(transaction => registryPersistence.isSuperseded(transaction, request));
    }

    async function completeWithoutPublishing(): Promise<RegistryQueueWriteResult> {
      await runTransaction(transaction => registryPersistence.completeWithoutPublishing(transaction, requestId));
      return { status: 'unchanged' };
    }

    const switchAndFinalize = () => switchPointerAndFinalize<RegistryQueueWriteResult>(
      requestId,
      async (snapshotId, currentEtag, recovery) => {
        const finalized = await runTransaction(transaction => registryPersistence.finalizePostCas(transaction, {
          requestId, snapshotId, currentEtag,
        }));
        return {
          status: 'succeeded', requestId, kind, recovery,
          generation: finalized.generation,
        };
      },
      async () => await isSuperseded() ? completeWithoutPublishing() : undefined,
    );

    const existingSnapshot = await runTransaction(transaction => (
      registryPersistence.readSnapshotByRequest(transaction, requestId)
    ));
    // Always inspect R2 first. A now-superseded snapshot can already be public
    // after a CAS whose DB finalization was interrupted.
    if (existingSnapshot?.status === 'ready') return switchAndFinalize();
    if (await isSuperseded()) {
      if (existingSnapshot !== null) await verifyDurableHeadPointer();
      return completeWithoutPublishing();
    }

    let phase: RegistryExecutionPhase = 'compose';
    try {
      const compositionBase = await loadCompositionBase();
      const target = readManifestTarget();
      if (target !== undefined) {
        await revalidateQueuedCardManifestDrift({
          idempotencyKey: request.idempotencyKey,
          target,
          headDescriptorHash: compositionBase.expectedPointer?.descriptorHash ?? null,
          currentIndex: compositionBase.base.kind === 'previous'
            ? compositionBase.base.verifiedIndex.current
            : null,
        });
      }
      if (source.kind === 'publisher_profile_changed' && compositionBase.base.kind === 'bootstrap') {
        // The first release reads the latest profile when it builds the public
        // package. There is no existing publisher projection to update yet.
        return await completeWithoutPublishing();
      }
      const sourceEnvelope = source.kind === 'package_restored' || source.kind === 'package_withdrawn'
        ? await runTransaction(transaction => registryPersistence.readCurrentPackageSource(transaction, request))
        : request.sourceEnvelope;
      if (sourceEnvelope === null) return await completeWithoutPublishing();
      const composition = await composeRegistryIndexPublicationV1({
        base: compositionBase.base,
        sourceEnvelope,
        expectedReleaseExecutionIdentity: null,
        resolveOpeningDirectory: (index, previous) => projectOpeningDirectory(index, previous, undefined),
        frozenIndexIdentity: existingSnapshot?.status === 'building'
          ? { sha256: existingSnapshot.indexSha256, byteLength: existingSnapshot.indexByteLength }
          : undefined,
      });
      await planAndSealRegistrySnapshot({
        requestId,
        compositionBase,
        composition,
        onPhase: next => { phase = next; },
      });
    } catch (cause) {
      const { failure } = classifyRegistryPublicationFailure(publicationBusiness, cause);
      if (failure.retryable) throw cause;
      const failureEnvelope = registryFailureEnvelope(failure, phase);
      await runTransaction(transaction => registryPersistence.recordPreCasFailure(transaction, {
        requestId, failureEnvelope,
      }));
      return { status: 'failed', requestId, kind, cause, failure: failureEnvelope.data };
    }
    return switchAndFinalize();
  }

  return Object.freeze({
    readMaintenanceBase,
    prepareMaintenanceRequest,
    publishMetadataRequest,
  });
}
