import { canonicalJsonEquals } from '@daoyuan/schema/canonical-json';
import 'server-only';

import {
  registrySnapshotPublicationSourceCodec,
} from '@daoyuan/registry/domain/snapshot-publication';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { failWithRecordedDefects } from '@daoyuan/monitoring/effect';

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
  type VerifiedRegistryReader,
} from './verified-current';
import { awaitPort } from '@daoyuan/effect-kit/ports';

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

  const readMaintenanceBase = Effect.fn('registry.publication.read-maintenance-base')(function* (): Effect.fn.Return<RegistryMaintenanceBaseV1, unknown> {
    const current = yield* readVerifiedCurrentOrEmpty();
    if (current.kind === 'empty') return current;
    return Object.freeze({
      kind: 'current',
      descriptor: current.pointer.descriptor,
      descriptorHash: current.pointer.descriptorHash,
      verifiedIndex: current.verifiedIndex,
    });
  });

  const prepareMaintenanceRequest = Effect.fn('registry.publication.prepare-maintenance-request')(function* (
    input: RegistryMaintenancePreparationInputV1,
  ): Effect.fn.Return<RegistryMaintenancePreparedRequestV1, unknown> {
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
    return yield* awaitPort(runTransaction((transaction) => runPromise(Effect.gen(function* () {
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
        const existing = yield* awaitPort(registryPersistence.readRequestByIdempotencyKey(
          transaction,
          { environment: blobPlatform.environment, idempotencyKey },
        ));
        if (existing !== null && (
          existing.trustDomain !== signingKeys.trustDomain
          || existing.kind !== decodedSource.kind
          || existing.sourceChangedAt !== input.sourceChangedAt
          || !canonicalJsonEquals(existing.source, decodedSource)
        )) {
          throw serviceError(
            'REGISTRY_MAINTENANCE_REQUEST_DIVERGED',
            'source_integrity',
            false,
            'Registry maintenance request identity has different frozen facts',
          );
        }

        const request = existing ?? (yield* awaitPort(registryPersistence.prepareRequest(transaction, {
          requestId: generateId(),
          environment: blobPlatform.environment,
          trustDomain: signingKeys.trustDomain,
          idempotencyKey,
          sourceChangedAt: input.sourceChangedAt,
          sourceEnvelope,
          expectedHeadDescriptorHash: input.expectedHeadDescriptorHash,
        }))).request;
        if (request.status !== 'failed') {
          return Object.freeze({
            requestId: request.requestId,
            kind: request.kind as RegistryMetadataPublicationRequestKind,
            status: request.status,
          });
        }
        retryIncarnation = nextMaintenanceRetryIncarnation(request, visitedRequestIds);
      }
    }))));
  });

  const publishMetadataRequest = Effect.fn('registry.publication.publish-metadata-request')(function* (
    request: RegistryPublicationRequestRead,
  ): Effect.fn.Return<RegistryQueueWriteResult, unknown> {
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

    const isSuperseded = Effect.fn('registry.publication.is-superseded')(function* (): Effect.fn.Return<boolean, unknown> {
      if (source.kind === 'snapshot_renewal') {
        return yield* awaitPort(runTransaction(transaction => runPromise(Effect.gen(function* () {
          const head = yield* awaitPort(registryPersistence.readHead(transaction, request.environment));
          if (head?.indexSha256 !== source.indexIdentity.sha256) return true;
          const snapshot = yield* awaitPort(registryPersistence.readSnapshot(transaction, head.snapshotId));
          if (snapshot?.descriptor === null || snapshot?.descriptor === undefined) {
            throw serviceError('REGISTRY_HEAD_INVALID', 'source_integrity', false, 'Registry head descriptor is missing');
          }
          return snapshot.descriptor.createdAt !== request.sourceChangedAt;
        }))));
      }
      const target = readManifestTarget();
      if (target !== undefined) {
        return createRegistryCardManifestSetV1((yield* awaitPort(loadCardManifests()))).hash !== target.hash;
      }
      return yield* awaitPort(runTransaction(transaction => registryPersistence.isSuperseded(transaction, request)));
    });

    const completeWithoutPublishing = Effect.fn('registry.publication.complete-without-publishing')(function* (): Effect.fn.Return<RegistryQueueWriteResult, unknown> {
      yield* awaitPort(runTransaction(transaction => registryPersistence.completeWithoutPublishing(transaction, requestId)));
      return { status: 'unchanged' };
    });

    const switchAndFinalize = () => switchPointerAndFinalize<RegistryQueueWriteResult>(
      requestId,
      (snapshotId, currentEtag, recovery) => runPromise(Effect.gen(function* () {
        const finalized = yield* awaitPort(runTransaction(transaction => registryPersistence.finalizePostCas(transaction, {
          requestId, snapshotId, currentEtag,
        })));
        return {
          status: 'succeeded', requestId, kind, recovery,
          generation: finalized.generation,
        };
      })),
      () => runPromise(Effect.gen(function* () {
        return (yield* isSuperseded()) ? yield* completeWithoutPublishing() : undefined;
      })),
    );

    const existingSnapshot = yield* awaitPort(runTransaction(transaction => (
      registryPersistence.readSnapshotByRequest(transaction, requestId)
    )));
    // Always inspect R2 first. A now-superseded snapshot can already be public
    // after a CAS whose DB finalization was interrupted.
    if (existingSnapshot?.status === 'ready') return yield* switchAndFinalize();
    if ((yield* isSuperseded())) {
      if (existingSnapshot !== null) yield* verifyDurableHeadPointer();
      return yield* completeWithoutPublishing();
    }

    let phase: RegistryExecutionPhase = 'compose';
    // Composes and seals the snapshot; a result here ends the request before the pointer switch.
    const compose = Effect.gen(function* (): Effect.fn.Return<RegistryQueueWriteResult | undefined, unknown> {
      const compositionBase = yield* loadCompositionBase();
      const target = readManifestTarget();
      if (target !== undefined) {
        yield* revalidateQueuedCardManifestDrift({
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
        return yield* completeWithoutPublishing();
      }
      const sourceEnvelope = source.kind === 'package_restored' || source.kind === 'package_withdrawn'
        ? (yield* awaitPort(runTransaction(transaction => registryPersistence.readCurrentPackageSource(transaction, request))))
        : request.sourceEnvelope;
      if (sourceEnvelope === null) return yield* completeWithoutPublishing();
      const composition = yield* awaitPort(composeRegistryIndexPublicationV1({
        base: compositionBase.base,
        sourceEnvelope,
        expectedReleaseExecutionIdentity: null,
        resolveOpeningDirectory: (index, previous) => runPromise(projectOpeningDirectory(index, previous, undefined)),
        frozenIndexIdentity: existingSnapshot?.status === 'building'
          ? { sha256: existingSnapshot.indexSha256, byteLength: existingSnapshot.indexByteLength }
          : undefined,
      }));
      yield* planAndSealRegistrySnapshot({
        requestId,
        compositionBase,
        composition,
        onPhase: next => { phase = next; },
      });
      return undefined;
    });
    const settled = yield* compose.pipe(
      failWithRecordedDefects,
      Effect.catch((cause) => Effect.gen(function* (): Effect.fn.Return<RegistryQueueWriteResult, unknown> {
        const { failure } = classifyRegistryPublicationFailure(publicationBusiness, cause);
        if (failure.retryable) return yield* Effect.fail(cause);
        const failureEnvelope = registryFailureEnvelope(failure, phase);
        yield* awaitPort(runTransaction(transaction => registryPersistence.recordPreCasFailure(transaction, {
          requestId, failureEnvelope,
        })));
        return { status: 'failed', requestId, kind, cause, failure: failureEnvelope.data };
      })),
    );
    if (settled !== undefined) return settled;
    return yield* switchAndFinalize();
  });

  return Object.freeze({
    readMaintenanceBase,
    prepareMaintenanceRequest,
    publishMetadataRequest,
  });
}
