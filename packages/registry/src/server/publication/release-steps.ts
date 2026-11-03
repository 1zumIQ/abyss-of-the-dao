import 'server-only';

import type {
  PublicationExecutionFenceV1,
  PublicationExhaustedRegistryHeadSettlement,
  PublicationWorkflowFailureRecordStepResultDataV2,
  PublicationWorkflowFailureRecordV1,
  PublicationWorkflowPublishRegistryResult,
  PublicationWorkflowRegistryWaitResult,
  WorkshopRegistryPublicationWorkflowStepService,
} from '@daoyuan/publication/domain';
import type {
  RegistryAvailablePackageV5,
  VerifiedRegistryIndex,
} from '@daoyuan/domain/registry/snapshot';
import type { ServerOwnedBlobPathname } from '@daoyuan/blob/workshop';

import { composeRegistryIndexPublicationV1 } from './index-composer';
import { publishReleaseDocumentObjectV1 } from './object-publisher';
import type {
  RegistryPublicationFence,
  RegistryPublicationRequestRead,
} from './persistence';
import type { RegistryPublicationContext } from './publication-context';
import {
  composeReleasePublicationProjection,
  releaseRequestIdempotencyKey,
  releaseRequestMatchesProjection,
  requireReleaseVisibleInIndex,
  requireReleaseRequestLineage,
  type ReleasePublicationProjector,
} from './release-projection';
import {
  pointerUncertain,
  registryFailureEnvelope,
  releaseRequestInvalid,
  serviceError,
  snapshotNotReady,
  unwrapPublicationResult,
} from './service-failure';
import {
  expectedPreviousPointerMatches,
  type RegistrySnapshotWriter,
} from './snapshot-writer';
import {
  exactCanonical,
  pointerMatchesDescriptor,
  type VerifiedRegistryReader,
} from './verified-current';

/** Workflow steps that publish one release through the Registry. */
export function createRegistryReleasePublicationSteps<Transaction>(
  context: RegistryPublicationContext<Transaction>,
  reader: VerifiedRegistryReader<Transaction>,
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
    readCurrentPointer,
    readVerifiedCurrentIndex,
    readVerifiedHistoricalIndex,
    readVerifiedDurableHeadPointer,
  } = reader;
  const {
    projectReleasePublication,
    recheckReleasePublication,
  } = projector;
  const {
    claimRequest,
    renewRegistryClaim,
    loadCompositionBase,
    recordPublishedObject,
    projectOpeningDirectory,
    planAndSealRegistrySnapshot,
    readSwitchState,
    switchPointerAndFinalize,
  } = writer;
  const lineageScope = Object.freeze({
    environment: blobPlatform.environment,
    trustDomain: signingKeys.trustDomain,
  });

  async function finalizeAfterCas(
    publicationFence: PublicationExecutionFenceV1,
    registryFence: RegistryPublicationFence,
    snapshotId: string,
    currentEtag: string,
    recovery: 'committed' | 'recovered',
  ): Promise<PublicationWorkflowPublishRegistryResult> {
    const committed = await runTransaction(async (transaction) => {
      const observedRequest = await registryPersistence.readRequest(
        transaction,
        registryFence.requestId,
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
      unwrapPublicationResult(await publicationPersistence.lockFinalization(
        transaction,
        publicationFence,
        finalization,
      ));
      const release = publicationBusiness.projectPackageRelease(
        finalization,
        observedRequest.source.release.publishedAt,
      );

      // Package/core locks intentionally precede the Registry writer lock.
      // Moderation follows package -> request/snapshot, so reversing this order
      // would deadlock precisely in the post-CAS withdrawal race we fence.
      const state = await registryPersistence.readPostCasReconciliationState(
        transaction,
        registryFence,
      );
      if (
        state.request.requestId !== observedRequest.requestId
        || !exactCanonical(state.request.sourceEnvelope, observedRequest.sourceEnvelope)
      ) {
        throw releaseRequestInvalid();
      }

      const { materialized, registry: registryFinalized, completed } = unwrapPublicationResult(
        await publicationPersistence.finalizeReleasePostCas(
          transaction,
          { fence: publicationFence, release },
          () => registryPersistence.finalizePostCas(
            transaction,
            { fence: registryFence, snapshotId, currentEtag },
          ),
        ),
      );
      return Object.freeze({
        result: Object.freeze({
          releaseId: completed.releaseId,
          changed: materialized.changed || registryFinalized.changed || completed.changed,
        }),
        cleanupOutboxIds: completed.cleanupOutboxIds,
      });
    });
    for (const outboxId of committed.cleanupOutboxIds) {
      deferCleanupOutbox?.(outboxId);
    }
    return publicationBusiness.parsePublishRegistryResult({
      ...committed.result,
      recovery,
    });
  }

  async function confirmSucceededRequest(request: RegistryPublicationRequestRead) {
    if (request.releasePublicationId === null) {
      throw releaseRequestInvalid();
    }
    requireReleaseRequestLineage(lineageScope, request, {
      releasePublicationId: request.releasePublicationId,
    });
    const state = await runTransaction((transaction) => (
      registryPersistence.readFinalizedPostCasReconciliationState(
        transaction,
        request.requestId,
      )
    ));
    if (
      state.state !== 'already_finalized'
      || state.request.requestId !== request.requestId
      || state.snapshot.status !== 'published'
      || state.snapshot.descriptor === null
      || request.plannedReleaseId === null
    ) {
      throw pointerUncertain();
    }
    let verifiedIndex: VerifiedRegistryIndex;
    if (state.head?.snapshotId === state.snapshot.snapshotId) {
      verifiedIndex = (await readVerifiedCurrentIndex(
        state.head,
        state.snapshot,
      )).verifiedIndex;
    } else {
      verifiedIndex = await readVerifiedHistoricalIndex(state.snapshot);
    }
    requireReleaseVisibleInIndex(verifiedIndex.current, request);
    return publicationBusiness.parseRecoveredRegistryResult({
      releaseId: request.plannedReleaseId,
      changed: false,
      recovery: 'recovered',
    });
  }

  async function prepareRegistryPublication(
    input: Parameters<WorkshopRegistryPublicationWorkflowStepService[
      'prepareRegistryPublication'
    ]>[0],
  ): Promise<Readonly<{ registryRequestId: string }>> {
    const fence = publicationBusiness.parseExecutionFence(input.fence);
    const idempotencyKey = releaseRequestIdempotencyKey(fence);
    const completed = await runTransaction(transaction => registryPersistence.readRequestByIdempotencyKey(transaction, {
      environment: blobPlatform.environment, idempotencyKey,
    }));
    if (completed?.status === 'succeeded') {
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
      if (replay?.status === 'succeeded') {
        requireReleaseRequestLineage(lineageScope, replay, fence);
        return replay;
      }
      // Keep the global package/publication -> Registry request lock order.
      // This recheck must precede lockNonterminalReleaseRequest.
      const facts = await recheckReleasePublication(transaction, fence, finalizationIdentity);
      if (replay !== null) {
        requireReleaseRequestLineage(lineageScope, replay, fence);
        const projection = composeReleasePublicationProjection(
          facts, source.release,
          replay.source.release.publishedAt,
        );
        if (!releaseRequestMatchesProjection(replay, projection)) {
          throw serviceError(
            'REGISTRY_RELEASE_REQUEST_RECONCILIATION_REQUIRED',
            'source_integrity',
            false,
            'The replayed Registry release request has different frozen facts',
          );
        }
        return replay;
      }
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
        const projection = composeReleasePublicationProjection(
          facts, source.release,
          nonterminal.request.source.release.publishedAt,
        );
        if (!releaseRequestMatchesProjection(nonterminal.request, projection)) {
          throw serviceError(
            'REGISTRY_RELEASE_REQUEST_RECONCILIATION_REQUIRED',
            'source_integrity',
            false,
            'The nonterminal Registry release request has different frozen facts',
          );
        }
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

  async function claimReleaseRequest(
    input: Parameters<WorkshopRegistryPublicationWorkflowStepService[
      'commitRegistrySnapshot'
    ]>[0],
  ) {
    const publicationFence = publicationBusiness.parseExecutionFence(input.fence);
    const existingRequest = await runTransaction((transaction) => (
      registryPersistence.readRequest(transaction, input.registryRequestId)
    ));
    if (existingRequest !== null) {
      requireReleaseRequestLineage(lineageScope, existingRequest, publicationFence);
    }
    if (existingRequest?.status === 'succeeded') {
      return Object.freeze({
        kind: 'succeeded' as const,
        request: existingRequest,
      });
    }
    if (existingRequest === null || existingRequest.status === 'failed') {
      throw serviceError(
        'REGISTRY_RELEASE_REQUEST_UNAVAILABLE',
        'publication_terminated',
        false,
        'Registry release request is unavailable',
      );
    }

    const claimed = await claimRequest(input.registryRequestId, publicationFence);
    const request = claimed.request;
    requireReleaseRequestLineage(lineageScope, request, publicationFence);
    return Object.freeze({
      kind: 'claimed' as const,
      publicationFence,
      claimed: Object.freeze({ ...claimed, request }),
    });
  }

  async function sealRegistrySnapshot(
    input: Parameters<WorkshopRegistryPublicationWorkflowStepService[
      'sealRegistrySnapshot'
    ]>[0],
  ): Promise<void> {
    const request = await claimReleaseRequest(input);
    if (request.kind === 'succeeded') return;
    const { publicationFence, claimed } = request;
    const frozenReleaseSource = claimed.request.source;

    const existingSnapshot = await runTransaction((transaction) => (
      registryPersistence.readSnapshotByRequest(transaction, claimed.request.requestId)
    ));
    if (existingSnapshot?.status === 'ready') {
      return;
    }

    let projection: Awaited<ReturnType<typeof projectReleasePublication>> | undefined = await projectReleasePublication(
      publicationFence,
      claimed.request.source.release.publishedAt,
    );
    if (!releaseRequestMatchesProjection(claimed.request, projection)) {
      throw serviceError(
        'REGISTRY_RELEASE_SOURCE_DIVERGED',
        'source_integrity',
        false,
        'Frozen Registry release facts diverged during publication',
      );
    }
    const { source, finalizationIdentity } = projection;
    const compositionBase = await loadCompositionBase();
    const composition = await composeRegistryIndexPublicationV1({
      base: compositionBase.base,
      sourceEnvelope: claimed.request.sourceEnvelope,
      resolveOpeningDirectory: index => projectOpeningDirectory(index, claimed, projection),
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
      (pkg): pkg is RegistryAvailablePackageV5 => (
        pkg.availability === 'available'
        && pkg.packageId === source.package.packageId
      ),
    );
    const releaseDocumentObject = await runTransaction((transaction) => (
      registryPersistence.readReleaseDocumentObject(transaction, claimed.fence)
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
      claimed,
      compositionBase,
      composition,
      beforeIndexPublication: async () => {
        if (projection === undefined) throw releaseRequestInvalid();
        const { verifiedDocument } = projection;
        // The full document is no longer needed after this upload/readback.
        // Do not pin it across the independent final locked re-projection.
        projection = undefined;
        await renewRegistryClaim(claimed.fence, claimed.request.claimedBy);
        const publishedDocument = await publishReleaseDocumentObjectV1({
          store: blobPlatform.publicStore,
          pathname: releaseDocumentObject.pathname as ServerOwnedBlobPathname,
          verifiedDocument,
          indexPackage,
          releaseVersion: source.release.version,
        });
        await recordPublishedObject(
          claimed.fence,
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
        if (!releaseRequestMatchesProjection(claimed.request, sealProjection)) {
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

  async function commitRegistrySnapshot(
    input: Parameters<WorkshopRegistryPublicationWorkflowStepService[
      'commitRegistrySnapshot'
    ]>[0],
  ): Promise<PublicationWorkflowPublishRegistryResult> {
    const request = await claimReleaseRequest(input);
    if (request.kind === 'succeeded') {
      return confirmSucceededRequest(request.request);
    }
    const { publicationFence, claimed } = request;
    const ready = await runTransaction((transaction) => (
      registryPersistence.readSnapshotByRequest(transaction, claimed.request.requestId)
    ));
    if (ready?.status !== 'ready') {
      throw snapshotNotReady();
    }
    return switchPointerAndFinalize(
      claimed.fence,
      claimed.request.claimedBy,
      (snapshotId, currentEtag, recovery) => finalizeAfterCas(
        publicationFence,
        claimed.fence,
        snapshotId,
        currentEtag,
        recovery,
      ),
    );
  }

  async function recordExecutionFailure(
    rawRecord: Parameters<WorkshopRegistryPublicationWorkflowStepService[
      'recordExecutionFailure'
    ]>[0],
  ): Promise<Exclude<
    PublicationWorkflowFailureRecordStepResultDataV2,
    PublicationWorkflowRegistryWaitResult
  >> {
    const record = publicationBusiness.parseFailureRecord(rawRecord);
    async function recordPublicationFailure(transaction: Transaction): Promise<void> {
      unwrapPublicationResult(await publicationPersistence.recordFailure(
        transaction,
        {
          releasePublicationId: record.address.releasePublicationId,
          attemptId: record.address.attemptId,
          generation: record.address.generation,
          workflowRunId: record.address.workflowRunId,
          failure: record.failure,
        },
      ));
    }
    if (
      record.phase.owner !== 'registry'
      || record.address.generation === null
    ) {
      await runTransaction(recordPublicationFailure);
      return Object.freeze({ status: 'recorded' });
    }
    const publicationFence = publicationBusiness.parseExecutionFence(record.address);
    const requestId = record.phase.registryRequestId ?? await runTransaction(
      async (transaction) => (
        await registryPersistence.readRequestByIdempotencyKey(transaction, {
          environment: blobPlatform.environment,
          idempotencyKey: releaseRequestIdempotencyKey(record.address),
        })
      )?.requestId ?? null,
    );

    if (requestId === null) {
      await runTransaction(recordPublicationFailure);
      return Object.freeze({ status: 'recorded' });
    }

    const request = await runTransaction((transaction) => (
      registryPersistence.readRequest(transaction, requestId)
    ));
    if (request === null) {
      throw serviceError(
        'REGISTRY_RELEASE_REQUEST_UNAVAILABLE',
        'infrastructure',
        true,
        'Registry release request is temporarily unavailable',
      );
    }
    requireReleaseRequestLineage(lineageScope, request, record.address);
    if (request.status === 'succeeded') {
      return Object.freeze({
        status: 'recovered_succeeded',
        value: await confirmSucceededRequest(request),
      });
    }
    if (request.status === 'failed') {
      await runTransaction(recordPublicationFailure);
      return Object.freeze({ status: 'recorded' });
    }

    const claimed = await claimRequest(requestId, publicationFence);
    const snapshot = await runTransaction((transaction) => (
      registryPersistence.readSnapshotByRequest(transaction, requestId)
    ));
    if (snapshot?.status === 'ready' && snapshot.descriptor !== null) {
      const pointer = await readCurrentPointer();
      if (pointerMatchesDescriptor(pointer, snapshot.descriptor)) {
        const recovered = await finalizeAfterCas(
          publicationFence,
          claimed.fence,
          snapshot.snapshotId,
          pointer!.etag,
          'recovered',
        );
        return Object.freeze({
          status: 'recovered_succeeded',
          value: publicationBusiness.parseRecoveredRegistryResult(recovered),
        });
      }
      const state = await readSwitchState(claimed.fence);
      if (!expectedPreviousPointerMatches(pointer, state)) {
        throw pointerUncertain();
      }
    } else {
      await readVerifiedDurableHeadPointer();
    }

    const failurePhase = snapshot === null
      ? 'prepare'
      : snapshot.status === 'building'
        ? 'publish_objects'
        : 'switch_pointer';
    await runTransaction(async (transaction) => {
      await recordPublicationFailure(transaction);
      await registryPersistence.recordPreCasFailure(transaction, {
        requestId,
        claimToken: claimed.fence.claimToken,
        failureEnvelope: registryFailureEnvelope(record.failure, failurePhase),
      });
    });
    return Object.freeze({ status: 'recorded' });
  }

  /**
   * A ready snapshot's signed descriptor may already be reachable, so it is
   * committed forward; any earlier head fails through the fenced recorder.
   * Neither path recomposes the frozen release input.
   */
  async function settleExhaustedReleaseExecution(
    rawRecord: PublicationWorkflowFailureRecordV1,
  ): Promise<PublicationExhaustedRegistryHeadSettlement> {
    const record = publicationBusiness.parseFailureRecord(rawRecord);
    const registryRequestId = record.phase.owner === 'registry'
      ? record.phase.registryRequestId
      : null;
    if (registryRequestId === null || record.address.generation === null) {
      throw releaseRequestInvalid();
    }
    const fence = publicationBusiness.parseExecutionFence(record.address);
    const snapshot = await runTransaction((transaction) => (
      registryPersistence.readSnapshotByRequest(transaction, registryRequestId)
    ));
    if (snapshot?.status === 'ready') {
      await commitRegistrySnapshot({ fence, registryRequestId });
      return 'published';
    }
    const recorded = await recordExecutionFailure(record);
    return recorded.status === 'recorded' ? 'failed' : 'published';
  }

  return Object.freeze({
    prepareRegistryPublication,
    sealRegistrySnapshot,
    commitRegistrySnapshot,
    recordExecutionFailure,
    settleExhaustedReleaseExecution,
  });
}
