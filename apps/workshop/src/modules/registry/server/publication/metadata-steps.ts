import 'server-only';

import {
  registrySnapshotPublicationSourceCodec,
} from '@/modules/registry/domain';

import { composeRegistryIndexPublicationV1 } from './index-composer';
import type {
  RegistryMaintenanceBaseV1,
  RegistryMaintenancePreparationInputV1,
  RegistryMaintenancePreparedRequestV1,
} from './maintenance';
import type {
  RegistryMetadataPublicationRequestKind,
  RegistryMetadataQueueDrainResult,
} from './metadata-queue';
import {
  RegistryPublicationPersistenceError,
  registryPublicationFailureCodec,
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
  ClaimedRegistryRequest,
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
  if (request.status !== 'failed') {
    throw serviceError(
      'REGISTRY_MAINTENANCE_REQUEST_DIVERGED',
      'source_integrity',
      false,
      'Registry maintenance retry lineage is invalid',
    );
  }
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
  } = context;
  const { readVerifiedCurrentOrEmpty } = reader;
  const {
    claimNextMetadataRequest,
    claimPreparedSnapshotRenewal,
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
    const decodedSource = registrySnapshotPublicationSourceCodec.decode(
      input.sourceEnvelope,
    ).data;
    if (decodedSource.kind === 'release_published') {
      throw serviceError(
        'REGISTRY_MAINTENANCE_REQUEST_INVALID',
        'source_integrity',
        false,
        'Registry maintenance cannot prepare a release-owned request',
      );
    }
    const sourceEnvelope = registrySnapshotPublicationSourceCodec.encode(decodedSource);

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
        if (existing !== null) {
          if (
            existing.trustDomain !== signingKeys.trustDomain
            || existing.kind !== sourceEnvelope.data.kind
            || existing.sourceChangedAt !== input.sourceChangedAt
            || !exactCanonical(existing.sourceEnvelope, sourceEnvelope)
          ) {
            throw serviceError(
              'REGISTRY_MAINTENANCE_REQUEST_DIVERGED',
              'source_integrity',
              false,
              'Registry maintenance request identity has different frozen facts',
            );
          }
          if (existing.status !== 'failed') {
            return Object.freeze({
              requestId: existing.requestId,
              kind: existing.kind as RegistryMetadataPublicationRequestKind,
              status: existing.status,
            });
          }
          retryIncarnation = nextMaintenanceRetryIncarnation(
            existing,
            visitedRequestIds,
          );
          continue;
        }

        const prepared = await registryPersistence.prepareRequest(transaction, {
          requestId: generateId(),
          environment: blobPlatform.environment,
          trustDomain: signingKeys.trustDomain,
          idempotencyKey,
          sourceChangedAt: input.sourceChangedAt,
          sourceEnvelope,
          expectedHeadDescriptorHash: input.expectedHeadDescriptorHash,
        });
        if (prepared.request.status === 'failed') {
          retryIncarnation = nextMaintenanceRetryIncarnation(
            prepared.request,
            visitedRequestIds,
          );
          continue;
        }
        return Object.freeze({
          requestId: prepared.request.requestId,
          kind: prepared.request.kind as RegistryMetadataPublicationRequestKind,
          status: prepared.request.status,
        });
      }
    });
  }

  async function finalizeMetadataAfterCas(
    claimed: ClaimedRegistryRequest,
    snapshotId: string,
    currentEtag: string,
    recovery: 'committed' | 'recovered',
  ): Promise<Extract<RegistryMetadataQueueDrainResult, { status: 'succeeded' }>> {
    if (claimed.request.kind === 'release_published') {
      throw serviceError(
        'REGISTRY_METADATA_REQUEST_INVALID',
        'source_integrity',
        false,
        'The metadata drainer cannot finalize a release-owned request',
      );
    }
    const { finalized, hasMore } = await runTransaction(async (transaction) => {
      const finalizedResult = await registryPersistence.finalizePostCas(transaction, {
        fence: claimed.fence,
        snapshotId,
        currentEtag,
      });
      const queueHasMore = await registryPersistence.hasQueuedRequests(transaction, {
        environment: blobPlatform.environment,
        trustDomain: signingKeys.trustDomain,
      });
      return Object.freeze({
        finalized: finalizedResult,
        hasMore: queueHasMore,
      });
    });
    return Object.freeze({
      status: 'succeeded',
      requestId: claimed.request.requestId,
      kind: claimed.request.kind,
      generation: finalized.generation,
      changed: finalized.changed,
      recovery,
      hasMore,
    });
  }

  async function publishClaimedMetadataRequest(
    claimed: ClaimedRegistryRequest,
  ): Promise<RegistryMetadataQueueDrainResult> {
    const kind = claimed.request.kind;
    if (kind === 'release_published') {
      throw serviceError(
        'REGISTRY_METADATA_CLAIM_INVALID',
        'source_integrity',
        false,
        'The metadata publisher claimed a release-owned request',
      );
    }
    const execution: { phase: RegistryExecutionPhase } = { phase: 'prepare' };
    // Callers await this inside `try`: the pointer may already have moved, so the
    // catch reports reconciliation_required instead of a pre-CAS failure.
    const switchAndFinalize = () => {
      execution.phase = 'switch_pointer';
      return switchPointerAndFinalize(
        claimed.fence,
        claimed.request.claimedBy,
        (snapshotId, currentEtag, recovery) => {
          execution.phase = 'reconcile';
          return finalizeMetadataAfterCas(claimed, snapshotId, currentEtag, recovery);
        },
      );
    };
    try {
      const existingSnapshot = await runTransaction((transaction) => (
        registryPersistence.readSnapshotByRequest(
          transaction,
          claimed.request.requestId,
        )
      ));
      if (existingSnapshot?.status === 'ready') {
        return await switchAndFinalize();
      }

      execution.phase = 'compose';
      const compositionBase = await loadCompositionBase();
      const composition = await composeRegistryIndexPublicationV1({
        base: compositionBase.base,
        sourceEnvelope: claimed.request.sourceEnvelope,
        expectedReleaseExecutionIdentity: null,
        resolveOpeningDirectory: index => projectOpeningDirectory(index, claimed),
        frozenIndexIdentity: existingSnapshot?.status === 'building'
          ? { sha256: existingSnapshot.indexSha256, byteLength: existingSnapshot.indexByteLength }
          : undefined,
      });
      if (composition.kind === 'release_published') {
        throw serviceError(
          'REGISTRY_METADATA_COMPOSITION_INVALID',
          'source_integrity',
          false,
          'Registry metadata composition produced a release mutation',
        );
      }
      await planAndSealRegistrySnapshot({
        claimed,
        compositionBase,
        composition,
        onPhase: (nextPhase) => { execution.phase = nextPhase; },
      });

      return await switchAndFinalize();
    } catch (error) {
      const failure = classifyRegistryPublicationFailure(publicationBusiness, error).failure;
      const persistedFailure = registryPublicationFailureCodec.encode({
        code: failure.code,
        phase: execution.phase,
        retryable: failure.retryable,
      }).data;
      if (
        execution.phase === 'switch_pointer'
        || execution.phase === 'reconcile'
      ) {
        return Object.freeze({
          status: 'reconciliation_required',
          requestId: claimed.request.requestId,
          kind,
          failure: persistedFailure,
          cause: error,
        });
      }

      try {
        await runTransaction((transaction) => (
          registryPersistence.recordPreCasFailure(transaction, {
            requestId: claimed.request.requestId,
            claimToken: claimed.fence.claimToken,
            failureEnvelope: registryFailureEnvelope(failure, execution.phase),
          })
        ));
      } catch (recordError) {
        if (
          recordError instanceof RegistryPublicationPersistenceError
          && recordError.code === 'post_cas_reconciliation_required'
        ) {
          return Object.freeze({
            status: 'reconciliation_required',
            requestId: claimed.request.requestId,
            kind,
            failure: persistedFailure,
            cause: error,
          });
        }
        throw recordError;
      }
      return Object.freeze({
        status: 'failed',
        requestId: claimed.request.requestId,
        kind,
        failure: persistedFailure,
        cause: error,
      });
    }
  }

  async function drainNextMetadataRequest(): Promise<RegistryMetadataQueueDrainResult> {
    const claimed = await claimNextMetadataRequest();
    if ('status' in claimed) return claimed;
    return publishClaimedMetadataRequest(claimed);
  }

  async function publishPreparedSnapshotRenewal(
    requestId: string,
  ): Promise<RegistryMetadataQueueDrainResult> {
    const claimed = await claimPreparedSnapshotRenewal(requestId);
    if ('status' in claimed) return claimed;
    return publishClaimedMetadataRequest(claimed);
  }

  return Object.freeze({
    readMaintenanceBase,
    prepareMaintenanceRequest,
    drainNextMetadataRequest,
    publishPreparedSnapshotRenewal,
  });
}
