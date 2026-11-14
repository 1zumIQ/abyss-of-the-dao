import 'server-only';

import type {
  PublicationExecutionFenceV1,
} from '@daoyuan/publication/domain/attempt';
import type {
  RegistryAvailablePackageV6,
} from '@daoyuan/domain/registry/snapshot';
import type { ServerOwnedBlobPathname } from '@daoyuan/blob/workshop';
import { z } from 'zod';

import type { RegistryQueueWriteResult } from './metadata-queue';
import { composeRegistryIndexPublicationV1 } from './index-composer';
import { publishReleaseDocumentObjectV1 } from './object-publisher';
import type {
  RegistryPublicationRequestRead,
} from './persistence';
import type { RegistryPublicationContext } from './publication-context';
import {
  composeReleasePublicationProjection,
  releaseRequestIdempotencyKey,
  releaseRequestMatchesProjection,
  requireReleaseRequestLineage,
  type ReleasePublicationProjector,
} from './release-projection';
import {
  classifyRegistryPublicationFailure,
  registryFailureEnvelope,
  type RegistryExecutionPhase,
  releaseRequestInvalid,
  serviceError,
  unwrapPublicationResult,
} from './service-failure';
import {
  type RegistrySnapshotWriter,
} from './snapshot-writer';
import {
  exactCanonical,
} from './verified-current';

/** Prepares the durable handoff and publishes it on the Registry Queue. */
export function createRegistryReleasePublicationSteps<Transaction>(
  context: RegistryPublicationContext<Transaction>,
  projector: ReleasePublicationProjector<Transaction>,
  writer: RegistrySnapshotWriter<Transaction>,
) {
  const {
    registryPersistence,
    publicationPersistence,
    runTransaction,
    blobPlatform,
    signingKeys,
    publicationBusiness,
    deferCleanupOutbox,
    generateId,
  } = context;
  const {
    projectReleasePublication,
    recheckReleasePublication,
  } = projector;
  const {
    loadCompositionBase,
    recordPublishedObject,
    projectOpeningDirectory,
    planAndSealRegistrySnapshot,
    switchPointerAndFinalize,
  } = writer;
  const lineageScope = Object.freeze({
    environment: blobPlatform.environment,
    trustDomain: signingKeys.trustDomain,
  });

  async function finalizeAfterCas(
    publicationFence: PublicationExecutionFenceV1,
    requestId: string,
    snapshotId: string,
    currentEtag: string,
    recovery: 'committed' | 'recovered',
  ): Promise<RegistryQueueWriteResult> {
    const committed = await runTransaction(async (transaction) => {
      const observedRequest = await registryPersistence.readRequest(
        transaction,
        requestId,
      );
      if (
        observedRequest === null
        || observedRequest.kind !== 'release_published'
        || observedRequest.source.kind !== 'release_published'
        || observedRequest.plannedReleaseId === null
      ) {
        throw releaseRequestInvalid();
      }
      const finalization = unwrapPublicationResult(
        await publicationPersistence.readFinalization(transaction, publicationFence),
      );
      const release = publicationBusiness.projectPackageRelease(
        finalization,
        observedRequest.source.release.publishedAt,
      );

      // readFinalization holds the package/core locks before the Registry request lock.
      // Moderation follows package -> request/snapshot, so reversing this order
      // would deadlock precisely in the post-CAS withdrawal race we fence.
      const state = await registryPersistence.readPostCasReconciliationState(
        transaction,
        requestId,
      );
      if (
        state.request.requestId !== observedRequest.requestId
        || !exactCanonical(state.request.sourceEnvelope, observedRequest.sourceEnvelope)
      ) {
        throw releaseRequestInvalid();
      }

      const { registry: registryFinalized, completed } = unwrapPublicationResult(
        await publicationPersistence.finalizeReleasePostCas(
          transaction,
          { fence: publicationFence, release },
          () => registryPersistence.finalizePostCas(
            transaction,
            { requestId, snapshotId, currentEtag },
          ),
        ),
      );
      return Object.freeze({
        generation: registryFinalized.generation,
        cleanupOutboxIds: completed.cleanupOutboxIds,
      });
    });
    for (const outboxId of committed.cleanupOutboxIds) {
      deferCleanupOutbox?.(outboxId);
    }
    return Object.freeze({
      status: 'succeeded',
      kind: 'release_published',
      requestId,
      generation: committed.generation,
      recovery,
    });
  }

  async function prepareRegistryPublication(
    input: Readonly<{ fence: PublicationExecutionFenceV1 }>,
  ): Promise<Readonly<{ registryRequestId: string }>> {
    const fence = publicationBusiness.parseExecutionFence(input.fence);
    const idempotencyKey = releaseRequestIdempotencyKey(fence);
    const completed = await runTransaction(transaction => registryPersistence.readRequestByIdempotencyKey(transaction, {
      environment: blobPlatform.environment, idempotencyKey,
    }));
    if (completed !== null) {
      requireReleaseRequestLineage(lineageScope, completed, fence);
      return Object.freeze({ registryRequestId: completed.requestId });
    }
    // Artifact reads and public projection happen outside the DB transaction.
    // The commit rechecks the exact immutable identities and mutable eligibility.
    const { source, finalizationIdentity } = await projectReleasePublication(fence);
    const request = await runTransaction(async (transaction) => {
      const replay = await registryPersistence.readRequestByIdempotencyKey(
        transaction,
        {
          environment: blobPlatform.environment,
          idempotencyKey,
        },
      );
      if (replay !== null) {
        requireReleaseRequestLineage(lineageScope, replay, fence);
        return replay;
      }
      // Keep the global package/publication -> Registry request lock order.
      // This recheck must precede lockNonterminalReleaseRequest.
      const facts = await recheckReleasePublication(transaction, fence, finalizationIdentity);
      const nonterminal = await registryPersistence.lockNonterminalReleaseRequest(
        transaction,
        {
          environment: blobPlatform.environment,
          trustDomain: signingKeys.trustDomain,
          releasePublicationId: fence.releasePublicationId,
        },
      );
      if (nonterminal.status === 'reconciliation_required') {
        throw serviceError(
          'REGISTRY_RELEASE_REQUEST_RECONCILIATION_REQUIRED',
          'finalization',
          true,
          'Registry release request history requires reconciliation',
        );
      }
      if (nonterminal.status === 'found') {
        requireReleaseRequestLineage(lineageScope, nonterminal.request, fence);
        if (nonterminal.request.idempotencyKey !== idempotencyKey) throw releaseRequestInvalid();
        return nonterminal.request;
      }
      const projection = composeReleasePublicationProjection(facts, source.release);
      const prepared = await registryPersistence.prepareRequest(transaction, {
        requestId: generateId(),
        environment: blobPlatform.environment,
        trustDomain: signingKeys.trustDomain,
        idempotencyKey,
        sourceChangedAt: projection.source.release.publishedAt,
        sourceEnvelope: projection.sourceEnvelope,
        packageRecordId: projection.source.package.packageRecordId,
        relatedPackageRecords: projection.relatedPackageRecords,
        releaseDocumentObjectId: generateId(),
      });
      return prepared.request;
    });
    return Object.freeze({ registryRequestId: request.requestId });
  }

  async function sealRegistrySnapshot(
    request: RegistryPublicationRequestRead,
    publicationFence: PublicationExecutionFenceV1,
    onPhase: (phase: RegistryExecutionPhase) => void,
  ): Promise<void> {
    requireReleaseRequestLineage(lineageScope, request, publicationFence);
    const { requestId } = request;
    const frozenReleaseSource = request.source;
    const existingSnapshot = await runTransaction(transaction => (
      registryPersistence.readSnapshotByRequest(transaction, requestId)
    ));
    if (existingSnapshot?.status === 'ready') return;

    onPhase('compose');
    let projection: Awaited<ReturnType<typeof projectReleasePublication>> | undefined = await projectReleasePublication(
      publicationFence,
      request.source.release.publishedAt,
    );
    if (!releaseRequestMatchesProjection(request, projection)) {
      throw serviceError(
        'REGISTRY_RELEASE_SOURCE_DIVERGED',
        'source_integrity',
        false,
        'Frozen Registry release facts diverged during publication',
      );
    }
    const { source, finalizationIdentity } = projection;
    const compositionBase = await loadCompositionBase();
    const sourceEnvelope = existingSnapshot?.status === 'building'
      && z.object({ schemaVersion: z.number() }).parse(request.sourceEnvelope).schemaVersion <= 2
      ? request.sourceEnvelope
      : projection.sourceEnvelope;
    const composition = await composeRegistryIndexPublicationV1({
      base: compositionBase.base,
      sourceEnvelope,
      resolveOpeningDirectory: index => projectOpeningDirectory(index, projection),
      frozenIndexIdentity: existingSnapshot?.status === 'building'
        ? { sha256: existingSnapshot.indexSha256, byteLength: existingSnapshot.indexByteLength }
        : undefined,
      expectedReleaseExecutionIdentity: {
        releasePublicationId: source.releasePublicationId,
        plannedReleaseId: source.plannedReleaseId,
        packageRecordId: source.package.packageRecordId,
        version: source.release.version,
      },
    });
    if (composition.kind !== 'release_published') {
      throw serviceError(
        'REGISTRY_RELEASE_COMPOSITION_INVALID',
        'source_integrity',
        false,
        'Registry release composition produced an invalid mutation',
      );
    }

    const indexPackage = composition.verifiedIndex.current.packages.find(
      (pkg): pkg is RegistryAvailablePackageV6 => (
        pkg.availability === 'available'
        && pkg.packageId === source.package.packageId
      ),
    );
    const releaseDocumentObject = await runTransaction((transaction) => (
      registryPersistence.readReleaseDocumentObject(transaction, requestId)
    ));
    if (indexPackage === undefined) {
      throw serviceError(
        'REGISTRY_RELEASE_OBJECT_INVALID',
        'source_integrity',
        false,
        'Registry release object plan is incomplete',
      );
    }
    await planAndSealRegistrySnapshot({
      requestId,
      onPhase,
      compositionBase,
      composition,
      beforeIndexPublication: async () => {
        if (projection === undefined) throw releaseRequestInvalid();
        const { verifiedDocument } = projection;
        // The full document is no longer needed after this upload/readback.
        // Do not pin it across the independent final locked re-projection.
        projection = undefined;
        const publishedDocument = await publishReleaseDocumentObjectV1({
          store: blobPlatform.publicStore,
          pathname: releaseDocumentObject.pathname as ServerOwnedBlobPathname,
          verifiedDocument,
          indexPackage,
          releaseVersion: source.release.version,
        });
        await recordPublishedObject(
          requestId,
          releaseDocumentObject.objectId,
          publishedDocument.destination,
        );
      },
      beforeSnapshotReady: async (transaction) => {
        const sealFacts = await recheckReleasePublication(transaction, publicationFence, finalizationIdentity);
        const sealProjection = composeReleasePublicationProjection(
          sealFacts, source.release,
          frozenReleaseSource.release.publishedAt,
        );
        if (!releaseRequestMatchesProjection(request, sealProjection)) {
          throw serviceError(
            'REGISTRY_RELEASE_SOURCE_DIVERGED',
            'source_integrity',
            false,
            'Frozen Registry release facts diverged before snapshot publication',
          );
        }
      },
    });
  }

  async function publishReleaseRequest(
    request: RegistryPublicationRequestRead,
  ): Promise<RegistryQueueWriteResult> {
    if (request.releasePublicationId === null) throw releaseRequestInvalid();
    const { releasePublicationId } = request;
    const attemptId = request.idempotencyKey.split(':').at(-1);
    if (attemptId === undefined || releaseRequestIdempotencyKey({
      releasePublicationId: request.releasePublicationId, attemptId,
    }) !== request.idempotencyKey) throw releaseRequestInvalid();

    const fence = unwrapPublicationResult(await runTransaction(transaction => (
      publicationPersistence.readRegistryHandoffFence(transaction, {
        releasePublicationId,
        attemptId,
      })
    )));
    requireReleaseRequestLineage(lineageScope, request, fence);
    let phase: RegistryExecutionPhase = 'prepare';
    try {
      await sealRegistrySnapshot(request, fence, next => { phase = next; });
    } catch (cause) {
      const { failure } = classifyRegistryPublicationFailure(publicationBusiness, cause);
      if (failure.retryable) throw cause;
      const failureEnvelope = registryFailureEnvelope(failure, phase);
      await runTransaction(async transaction => {
        unwrapPublicationResult(await publicationPersistence.assertCurrentAttempt(transaction, fence));
        await registryPersistence.recordPreCasFailure(transaction, {
          requestId: request.requestId,
          failureEnvelope,
        });
        unwrapPublicationResult(await publicationPersistence.recordFailure(transaction, {
          ...fence,
          attemptStatus: 'running',
          failure,
        }));
      });
      return Object.freeze({
        status: 'failed',
        requestId: request.requestId,
        kind: request.kind,
        failure: failureEnvelope.data,
        cause,
      });
    }
    return switchPointerAndFinalize(
      request.requestId,
      (snapshotId, etag, recovery) => finalizeAfterCas(fence, request.requestId, snapshotId, etag, recovery),
    );
  }

  return Object.freeze({ prepareRegistryPublication, publishReleaseRequest });
}
