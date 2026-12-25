import 'server-only';

import type {
  PublicationExecutionFenceV1,
} from '@daoyuan/publication/domain/attempt';
import type {
  RegistryAvailablePackageV6,
} from '@daoyuan/domain/registry/snapshot';
import type { ServerOwnedBlobPathname } from '@daoyuan/blob/workshop';
import * as z from 'zod';
import * as Effect from 'effect/Effect';
import { failWithRecordedDefects } from '@daoyuan/effect-kit/failure';
import { runPromise } from '@daoyuan/effect-kit/run';

import type { RegistryQueueWriteResult } from './metadata-queue';
import { composeRegistryIndexPublicationV1 } from './index-composer';
import { publishReleaseDocumentObjectV1 } from './object-publisher';
import type {
  RegistryPublicationRequestRead,
  RegistryReleasePublicationRequestRead,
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
import { awaitPort } from '@daoyuan/effect-kit/ports';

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
    deferCleanupOutbox,
    generateId,
  } = context;
  const {
    prepareReleaseDescriptor,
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

  const finalizeAfterCas = Effect.fn('registry.publication.finalize-after-cas')(function* (
    publicationFence: PublicationExecutionFenceV1,
    requestId: string,
    snapshotId: string,
    currentEtag: string,
    recovery: 'committed' | 'recovered',
  ): Effect.fn.Return<RegistryQueueWriteResult, unknown> {
    const committed = yield* awaitPort(runTransaction((transaction) => runPromise(Effect.gen(function* () {
      const finalization = yield* unwrapPublicationResult(
        (yield* awaitPort(publicationPersistence.readFinalization(transaction, publicationFence))),
      );

      // readFinalization holds the package/core locks before the Registry request lock.
      // Moderation follows package -> request/snapshot, so reversing this order
      // would deadlock precisely in the post-CAS withdrawal race we fence.
      const state = yield* awaitPort(registryPersistence.readPostCasReconciliationState(
        transaction,
        requestId,
      ));
      requireReleaseRequestLineage(lineageScope, state.request, publicationFence);

      const { registry: registryFinalized, completed } = yield* unwrapPublicationResult(
        (yield* awaitPort(publicationPersistence.finalizeReleasePostCas(
          transaction,
          {
            fence: publicationFence,
            finalization,
            publishedAt: state.request.source.release.publishedAt,
          },
          // The request, snapshot and head rows stay locked by the state read.
          () => registryPersistence.finalizePostCas(
            transaction,
            { requestId, snapshotId, currentEtag },
            state,
          ),
        ))),
      );
      return Object.freeze({
        generation: registryFinalized.generation,
        cleanupOutboxIds: completed.cleanupOutboxIds,
      });
    }))));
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
  });

  const prepareRegistryPublication = Effect.fn('registry.publication.prepare-registry-publication')(function* (
    input: Readonly<{ fence: PublicationExecutionFenceV1 }>,
  ): Effect.fn.Return<Readonly<{ registryRequestId: string }>, unknown> {
    const { fence } = input;
    const idempotencyKey = releaseRequestIdempotencyKey(fence);
    const completed = yield* awaitPort(runTransaction(transaction => registryPersistence.readRequestByIdempotencyKey(transaction, {
      environment: blobPlatform.environment, idempotencyKey,
    })));
    if (completed !== null) {
      requireReleaseRequestLineage(lineageScope, completed, fence);
      return Object.freeze({ registryRequestId: completed.requestId });
    }
    // Verify the new release outside the transaction. The commit rechecks its
    // identity and eligibility, then freezes the current package history.
    const { release, finalization } = yield* prepareReleaseDescriptor(fence);
    const request = yield* awaitPort(runTransaction((transaction) => runPromise(Effect.gen(function* () {
      const replay = yield* awaitPort(registryPersistence.readRequestByIdempotencyKey(
        transaction,
        {
          environment: blobPlatform.environment,
          idempotencyKey,
        },
      ));
      if (replay !== null) {
        requireReleaseRequestLineage(lineageScope, replay, fence);
        return replay;
      }
      // Keep the global package/publication -> Registry request lock order.
      // This recheck must precede lockNonterminalReleaseRequest.
      const facts = yield* recheckReleasePublication(transaction, fence, finalization);
      const nonterminal = yield* awaitPort(registryPersistence.lockNonterminalReleaseRequest(
        transaction,
        {
          environment: blobPlatform.environment,
          trustDomain: signingKeys.trustDomain,
          releasePublicationId: fence.releasePublicationId,
        },
      ));
      if (nonterminal.status === 'reconciliation_required') {
        return yield* Effect.fail(serviceError(
          'REGISTRY_RELEASE_REQUEST_RECONCILIATION_REQUIRED',
          'finalization',
          true,
          'Registry release request history requires reconciliation',
        ));
      }
      if (nonterminal.status === 'found') {
        requireReleaseRequestLineage(lineageScope, nonterminal.request, fence);
        if (nonterminal.request.idempotencyKey !== idempotencyKey) return yield* Effect.fail(releaseRequestInvalid());
        return nonterminal.request;
      }
      const projection = composeReleasePublicationProjection(facts, release);
      const prepared = yield* awaitPort(registryPersistence.prepareRequest(transaction, {
        requestId: generateId(),
        environment: blobPlatform.environment,
        trustDomain: signingKeys.trustDomain,
        idempotencyKey,
        sourceChangedAt: projection.source.release.publishedAt,
        sourceEnvelope: projection.sourceEnvelope,
        packageRecordId: projection.source.package.packageRecordId,
        relatedPackageRecords: projection.relatedPackageRecords,
        releaseDocumentObjectId: generateId(),
      }));
      return prepared.request;
    }))));
    return Object.freeze({ registryRequestId: request.requestId });
  });

  const sealRegistrySnapshot = Effect.fn('registry.publication.seal-registry-snapshot')(function* (
    request: RegistryPublicationRequestRead,
    publicationFence: PublicationExecutionFenceV1,
    onPhase: (phase: RegistryExecutionPhase) => void,
  ): Effect.fn.Return<void, unknown> {
    requireReleaseRequestLineage(lineageScope, request, publicationFence);
    const { requestId } = request;
    const frozenReleaseSource = request.source;
    const existingSnapshot = yield* awaitPort(runTransaction(transaction => (
      registryPersistence.readSnapshotByRequest(transaction, requestId)
    )));
    if (existingSnapshot?.status === 'ready') return;

    onPhase('compose');
    let projection: Effect.Success<ReturnType<typeof projectReleasePublication>> | undefined = yield* projectReleasePublication(
      publicationFence,
      request.source.release.publishedAt,
    );
    if (!releaseRequestMatchesProjection(request, projection)) {
      return yield* Effect.fail(serviceError(
        'REGISTRY_RELEASE_SOURCE_DIVERGED',
        'source_integrity',
        false,
        'Frozen Registry release facts diverged during publication',
      ));
    }
    const { source, finalization } = projection;
    const compositionBase = yield* loadCompositionBase();
    const sourceEnvelope = existingSnapshot?.status === 'building'
      && z.object({ schemaVersion: z.number() }).parse(request.sourceEnvelope).schemaVersion <= 2
      ? request.sourceEnvelope
      : projection.sourceEnvelope;
    const composition = yield* awaitPort(composeRegistryIndexPublicationV1({
      base: compositionBase.base,
      sourceEnvelope,
      resolveOpeningDirectory: (index, previous) => runPromise(projectOpeningDirectory(index, previous, projection)),
      frozenIndexIdentity: existingSnapshot?.status === 'building'
        ? { sha256: existingSnapshot.indexSha256, byteLength: existingSnapshot.indexByteLength }
        : undefined,
      expectedReleaseExecutionIdentity: {
        releasePublicationId: source.releasePublicationId,
        plannedReleaseId: source.plannedReleaseId,
        packageRecordId: source.package.packageRecordId,
        version: source.release.version,
      },
    }));
    if (composition.kind !== 'release_published') {
      return yield* Effect.fail(serviceError(
        'REGISTRY_RELEASE_COMPOSITION_INVALID',
        'source_integrity',
        false,
        'Registry release composition produced an invalid mutation',
      ));
    }

    const indexPackage = composition.verifiedIndex.current.packages.find(
      (pkg): pkg is RegistryAvailablePackageV6 => (
        pkg.availability === 'available'
        && pkg.packageId === source.package.packageId
      ),
    );
    const releaseDocumentObject = yield* awaitPort(runTransaction((transaction) => (
      registryPersistence.readReleaseDocumentObject(transaction, requestId)
    )));
    if (indexPackage === undefined) {
      return yield* Effect.fail(serviceError(
        'REGISTRY_RELEASE_OBJECT_INVALID',
        'source_integrity',
        false,
        'Registry release object plan is incomplete',
      ));
    }
    yield* planAndSealRegistrySnapshot({
      requestId,
      onPhase,
      compositionBase,
      composition,
      beforeIndexPublication: () => runPromise(Effect.gen(function* () {
        if (projection === undefined) return yield* Effect.fail(releaseRequestInvalid());
        const { verifiedDocument } = projection;
        // The full document is no longer needed after this upload/readback.
        // Do not pin it across the independent final locked re-projection.
        projection = undefined;
        const publishedDocument = yield* publishReleaseDocumentObjectV1({
          store: blobPlatform.publicStore,
          pathname: releaseDocumentObject.pathname as ServerOwnedBlobPathname,
          verifiedDocument,
          indexPackage,
          releaseVersion: source.release.version,
        });
        yield* recordPublishedObject(
          requestId,
          releaseDocumentObject.objectId,
          publishedDocument.destination,
        );
      })),
      beforeSnapshotReady: (transaction) => runPromise(Effect.gen(function* () {
        const sealFacts = yield* recheckReleasePublication(transaction, publicationFence, finalization);
        const sealProjection = composeReleasePublicationProjection(
          sealFacts, source.release,
          frozenReleaseSource.release.publishedAt,
        );
        if (!releaseRequestMatchesProjection(request, sealProjection)) {
          return yield* Effect.fail(serviceError(
            'REGISTRY_RELEASE_SOURCE_DIVERGED',
            'source_integrity',
            false,
            'Frozen Registry release facts diverged before snapshot publication',
          ));
        }
      })),
    });
  });

  const publishReleaseRequest = Effect.fn('registry.publication.publish-release-request')(function* (
    request: RegistryReleasePublicationRequestRead,
  ): Effect.fn.Return<RegistryQueueWriteResult, unknown> {
    const { releasePublicationId } = request;
    const attemptId = request.idempotencyKey.split(':').at(-1);
    if (attemptId === undefined || releaseRequestIdempotencyKey({
      releasePublicationId: request.releasePublicationId, attemptId,
    }) !== request.idempotencyKey) return yield* Effect.fail(releaseRequestInvalid());

    const fence = yield* unwrapPublicationResult((yield* awaitPort(runTransaction(transaction => (
      publicationPersistence.readRegistryHandoffFence(transaction, {
        releasePublicationId,
        attemptId,
      })
    )))));
    requireReleaseRequestLineage(lineageScope, request, fence);
    let phase: RegistryExecutionPhase = 'prepare';
    // A terminal sealing failure is recorded on the request and the attempt;
    // a retryable one propagates for redelivery.
    const sealFailure = yield* sealRegistrySnapshot(request, fence, next => { phase = next; }).pipe(
      Effect.as(undefined),
      failWithRecordedDefects,
      Effect.catch((cause) => Effect.gen(function* (): Effect.fn.Return<RegistryQueueWriteResult, unknown> {
        const { failure } = classifyRegistryPublicationFailure(cause);
        if (failure.retryable) return yield* Effect.fail(cause);
        const failureEnvelope = registryFailureEnvelope(failure, phase);
        yield* awaitPort(runTransaction(transaction => runPromise(Effect.gen(function* () {
          yield* unwrapPublicationResult((yield* awaitPort(publicationPersistence.assertCurrentAttempt(transaction, fence))));
          yield* awaitPort(registryPersistence.recordPreCasFailure(transaction, {
            requestId: request.requestId,
            failureEnvelope,
          }));
          yield* unwrapPublicationResult((yield* awaitPort(publicationPersistence.recordFailure(transaction, {
            ...fence,
            attemptStatus: 'running',
            failure,
          }))));
        }))));
        return Object.freeze({
          status: 'failed',
          requestId: request.requestId,
          kind: request.kind,
          failure: failureEnvelope.data,
          cause,
        });
      })),
    );
    if (sealFailure !== undefined) return sealFailure;
    return yield* switchPointerAndFinalize(
      request.requestId,
      (snapshotId, etag, recovery) => runPromise(finalizeAfterCas(fence, request.requestId, snapshotId, etag, recovery)),
    );
  });

  return Object.freeze({ prepareRegistryPublication, publishReleaseRequest });
}
