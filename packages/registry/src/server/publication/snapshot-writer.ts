import 'server-only';

import type { DymodSigningKey } from '@daoyuan/domain/dymod/signing';
import { encodeRegistryCanonicalJson, type RegistryIndex } from '@daoyuan/domain/registry/snapshot';
import {
  REGISTRY_SNAPSHOT_DESCRIPTOR_MAX_CANONICAL_BYTES,
  registrySnapshotDescriptorWireSchemaV1,
  type RegistrySnapshotDescriptorWireV1,
} from '@daoyuan/domain/registry/authority';
import { RELEASE_DOCUMENT_MAX_CANONICAL_BYTES } from '@daoyuan/domain/registry/snapshot-limits';
import {
  openingDirectoryLocator,
  verifyOpeningDirectoryCanonicalBytes,
  verifyWriterOpeningDirectoryCanonicalBytes,
  type VerifiedOpeningDirectoryV1,
} from '@daoyuan/domain/registry/opening-directory';
import {
  readWorkshopBlobWithinLimit,
  WorkshopBlobReadLimitError,
  type ServerOwnedBlobPathname,
  type WorkshopRegistryCurrentPointerStorePort,
} from '@daoyuan/blob/workshop';
import * as Effect from 'effect/Effect';
import * as EffectResult from 'effect/Result';
import { runPromise } from '@daoyuan/effect-kit/run';

import {
  composeRegistryBootstrapBaseV1,
  type RegistryIndexCompositionBaseV1,
  type RegistryIndexCompositionPreviousV1,
  type ResolvedOpeningDirectoryV1,
  type RegistryIndexPublicationCompositionV1,
} from './index-composer';
import {
  publishOpeningDirectoryObjectV1,
  publishRegistryIndexObjectV1,
} from './object-publisher';
import { composeRegistryOpeningDirectory } from './opening-directory-composer';
import type {
  PlanRegistryIndexSnapshotResult,
  RegistryPostCasReconciliationState,
  RegistryPublicationSnapshotRead,
} from './persistence';
import type { RegistryPublicationContext } from './publication-context';
import type { ReleasePublicationProjection } from './release-projection';
import {
  pointerUncertain,
  serviceError,
  signingConfigurationInvalid,
  snapshotNotReady,
  type RegistryExecutionPhase,
} from './service-failure';
import { createEd25519RegistrySnapshotDescriptorSignerV1 } from './signer';
import {
  pointerMatchesDescriptor,
  type CurrentPointerObservation,
  type VerifiedRegistryReader,
} from './verified-current';
import { awaitPort, portStep, promiseFunction } from '@daoyuan/effect-kit/ports';

type CurrentPointerWrite =
  | Awaited<ReturnType<WorkshopRegistryCurrentPointerStorePort['createIfAbsent']>>
  | Awaited<ReturnType<WorkshopRegistryCurrentPointerStorePort['compareAndSwap']>>;

const REGISTRY_CURRENT_CACHE_MAX_AGE_SECONDS = 60;

type OpeningDirectoryLocator = NonNullable<RegistryIndex['openingDirectory']>;

function planMatchesCompositionBase(
  plan: PlanRegistryIndexSnapshotResult,
  expectedPointer: CurrentPointerObservation | null,
): boolean {
  return expectedPointer === null
    ? plan.head === null
      && plan.snapshot.previousSnapshotId === null
      && plan.snapshot.expectedCurrentEtag === null
      && plan.snapshot.expectedHeadRevision === null
    : plan.head !== null
      && plan.head.currentEtag === expectedPointer.etag
      && plan.head.generation === expectedPointer.descriptor.generation
      && plan.head.indexPathname === expectedPointer.descriptor.indexPath
      && plan.head.indexSha256 === expectedPointer.descriptor.indexSha256
      && plan.head.descriptorHash === expectedPointer.descriptorHash
      && plan.snapshot.previousSnapshotId === plan.head.snapshotId
      && plan.snapshot.expectedCurrentEtag === plan.head.currentEtag
      && plan.snapshot.expectedHeadRevision === plan.head.revision;
}

function expectedPreviousPointerMatches(
  pointer: CurrentPointerObservation | null,
  state: RegistryPostCasReconciliationState,
): boolean {
  if (state.snapshot.previousSnapshotId === null) return pointer === null;
  const previous = state.expectedPreviousSnapshot;
  return previous?.descriptor !== null
    && previous?.descriptor !== undefined
    && pointerMatchesDescriptor(
      pointer,
      previous.descriptor,
      state.snapshot.expectedCurrentEtag,
    );
}

/** Seals snapshots and switches the current pointer for the Queue writer. */
export function createRegistrySnapshotWriter<Transaction>(
  context: RegistryPublicationContext<Transaction>,
  reader: VerifiedRegistryReader<Transaction>,
) {
  const {
    registryPersistence,
    runTransaction,
    blobPlatform,
    currentPointerStore,
    signingKeys,
    loadCardManifests,
    generateId,
    now,
    contentBaseUrl,
  } = context;
  const { readCurrentPointer, readVerifiedCurrentOrEmpty } = reader;

  const loadCompositionBase = Effect.fn('registry.publication.load-composition-base')(function* (): Effect.fn.Return<Readonly<{
    base: RegistryIndexCompositionBaseV1;
    expectedPointer: CurrentPointerObservation | null;
  }>, unknown> {
    const current = yield* readVerifiedCurrentOrEmpty();
    if (current.kind === 'current') {
      return Object.freeze({
        base: Object.freeze({ kind: 'previous', verifiedIndex: current.verifiedIndex }),
        expectedPointer: current.pointer,
      });
    }
    const bootstrap = yield* awaitPort(composeRegistryBootstrapBaseV1({
      cardManifests: (yield* awaitPort(loadCardManifests())),
      packages: [],
    }));
    return Object.freeze({
      base: Object.freeze({
        kind: 'bootstrap',
        verifiedIndex: bootstrap.verifiedIndex,
      }),
      expectedPointer: null,
    });
  });

  const recordPublishedObject = Effect.fn('registry.publication.record-published-object')(function* (
    requestId: string,
    objectId: string,
    destination: Readonly<{ url: string; etag: string }>,
  ): Effect.fn.Return<void, unknown> {
    yield* awaitPort(runTransaction((transaction) => runPromise(Effect.gen(function* () {
      yield* awaitPort(registryPersistence.recordObjectWritten(transaction, {
        requestId,
        objectId,
        url: destination.url,
        etag: destination.etag,
      }));
      yield* awaitPort(registryPersistence.recordObjectVerified(transaction, { requestId, objectId }));
    }))));
  });

  /** Null when no object is stored at the pathname. */
  const readPublishedOpeningDirectoryBytes = Effect.fn('registry.publication.read-published-opening-directory-bytes')(function* (
    locator: Readonly<{ pathname: string; byteLength: number }>,
  ): Effect.fn.Return<Uint8Array | null, unknown> {
    const object = yield* awaitPort(blobPlatform.publicStore.get(locator.pathname as ServerOwnedBlobPathname, {bodyTimeoutMs: 45_000}));
    return object === null ? null : (yield* awaitPort(readWorkshopBlobWithinLimit(object, locator.byteLength)));
  });

  /** The writer-version directory the previous Index pins, or null when it is absent or not authentic. */
  const readReusableOpeningDirectory = Effect.fn('registry.publication.read-reusable-opening-directory')(function* (
    locator: OpeningDirectoryLocator,
  ): Effect.fn.Return<VerifiedOpeningDirectoryV1 | null, unknown> {
    const bytes = yield* readPublishedOpeningDirectoryBytes(locator).pipe(
      // An object declared larger than the pinned directory is not the authentic
      // object. Transport, including a stream that runs past its declared size,
      // keeps today's retry semantics: never switch paths on a transient failure.
      Effect.catchIf(
        (error) => error instanceof WorkshopBlobReadLimitError && error.declaredSizeInBytes > error.maximumSizeInBytes,
        () => Effect.succeed(null),
      ),
    );
    if (bytes === null) return null;
    return yield* portStep(() => verifyWriterOpeningDirectoryCanonicalBytes(bytes, locator)).pipe(
      // A damaged or other-version accelerator: rebuild from exact ReleaseDocuments.
      Effect.orElseSucceed(() => null),
    );
  });

  /** `previous` is the verified Index `index` overlays with its change, or null for a bootstrap base. */
  const projectOpeningDirectory = Effect.fn('registry.publication.project-opening-directory')(function* (
    index: RegistryIndex,
    previous: RegistryIndexCompositionPreviousV1 | null,
    incoming: ReleasePublicationProjection | undefined,
  ): Effect.fn.Return<ResolvedOpeningDirectoryV1, unknown> {
    const previousRead: { directory: VerifiedOpeningDirectoryV1 | null } = { directory: null };
    const readOpeningDirectory = promiseFunction(Effect.fn('registry.publication.read-previous-opening-directory')(function* (
      locator: OpeningDirectoryLocator,
    ): Effect.fn.Return<VerifiedOpeningDirectoryV1 | null, unknown> {
      previousRead.directory = yield* readReusableOpeningDirectory(locator);
      return previousRead.directory;
    }));
    const directory = yield* composeRegistryOpeningDirectory({
      index,
      incoming: incoming === undefined ? undefined : {packageId: incoming.source.package.packageId, version: incoming.source.release.version, get bytes() { return incoming.verifiedDocument.identity.bytes; }},
      previous: previous === null ? undefined : { ...previous, readOpeningDirectory },
      readReleaseDocument: pathname => runPromise(Effect.gen(function* () {
        const object = yield* awaitPort(blobPlatform.publicStore.get(pathname as ServerOwnedBlobPathname, {bodyTimeoutMs: 45_000}));
        if (object === null) throw serviceError('REGISTRY_OPENING_DIRECTORY_SOURCE_UNAVAILABLE', 'source_integrity', true, 'An exact opening directory release is unavailable');
        return yield* awaitPort(readWorkshopBlobWithinLimit(object, RELEASE_DOCUMENT_MAX_CANONICAL_BYTES));
      })),
    });
    // A rebuild can reach the same identity after a failed read, when the stored object may be missing.
    const stored = previousRead.directory?.identity.sha256 === directory.identity.sha256;
    return Object.freeze({ directory, stored });
  });

  const planAndSealRegistrySnapshot = Effect.fn('registry.publication.plan-and-seal-registry-snapshot')(function* (input: Readonly<{
    requestId: string;
    compositionBase: Effect.Success<ReturnType<typeof loadCompositionBase>>;
    composition: RegistryIndexPublicationCompositionV1;
    beforeIndexPublication?: (
      plan: PlanRegistryIndexSnapshotResult,
    ) => Promise<void>;
    beforeSnapshotReady?: (transaction: Transaction) => Promise<void>;
    onPhase?: (phase: RegistryExecutionPhase) => void;
  }>): Effect.fn.Return<RegistryPublicationSnapshotRead, unknown> {
    const {
      requestId,
      compositionBase,
      composition,
      beforeIndexPublication,
      beforeSnapshotReady,
      onPhase,
    } = input;
    const plan = yield* awaitPort(runTransaction((transaction) => (
      registryPersistence.planIndexSnapshot(transaction, {
        requestId,
        indexObjectId: generateId(),
        snapshotId: generateId(),
        indexSha256: composition.verifiedIndex.identity.sha256,
        indexByteLength: composition.verifiedIndex.identity.byteLength,
        openingDirectory: composition.verifiedIndex.current.openingDirectory === null ? null : { ...composition.verifiedIndex.current.openingDirectory, objectId: generateId() },
        publisherProjectionChanged: composition.change === null ? null : composition.change.publisherIds.length > 0,
      })
    )));
    if (!planMatchesCompositionBase(plan, compositionBase.expectedPointer)) {
      throw pointerUncertain();
    }

    onPhase?.('publish_objects');
    yield* awaitPort(beforeIndexPublication?.(plan));
    if (plan.openingDirectoryObject !== null) {
      const directoryObject = plan.openingDirectoryObject;
      // Like a renewal, a directory whose object this composition just read
      // back is already stored, so a verified object is not written again.
      const stored = composition.kind === 'snapshot_renewal' || composition.openingDirectoryStored;
      if (!stored || directoryObject.status !== 'verified') {
        let directory: VerifiedOpeningDirectoryV1;
        if (composition.kind === 'snapshot_renewal') {
          const bytes = yield* readPublishedOpeningDirectoryBytes({pathname: directoryObject.pathname, byteLength: directoryObject.canonicalByteLength});
          if (bytes === null) throw serviceError('REGISTRY_OPENING_DIRECTORY_SOURCE_UNAVAILABLE', 'source_integrity', true, 'Opening directory is unavailable');
          directory = yield* awaitPort(verifyOpeningDirectoryCanonicalBytes(bytes, {sha256: directoryObject.canonicalSha256, byteLength: directoryObject.canonicalByteLength}));
        } else {
          if (composition.openingDirectory === null) throw serviceError('REGISTRY_OPENING_DIRECTORY_SOURCE_INVALID', 'source_integrity', false, 'Opening directory is missing from the composition');
          directory = composition.openingDirectory;
        }
        if (openingDirectoryLocator(directory).pathname !== directoryObject.pathname) throw serviceError('REGISTRY_OPENING_DIRECTORY_SOURCE_INVALID', 'source_integrity', false, 'Opening directory identity diverged');
        const publishedDirectory = yield* publishOpeningDirectoryObjectV1({store: blobPlatform.publicStore, pathname: directoryObject.pathname as ServerOwnedBlobPathname, verifiedDirectory: directory});
        yield* recordPublishedObject(requestId, directoryObject.objectId, publishedDirectory.destination);
      }
    }

    // Renewal already verified these exact bytes while loading the durable
    // current head. Reuse the content-addressed object and only mint a fresh
    // generation/descriptor; no Blob rewrite is needed.
    if (
      composition.kind !== 'snapshot_renewal'
      || plan.indexObject.status !== 'verified'
    ) {
      const publishedIndex = yield* publishRegistryIndexObjectV1({
        store: blobPlatform.publicStore,
        pathname: plan.indexObject.pathname as ServerOwnedBlobPathname,
        verifiedIndex: composition.verifiedIndex,
      });
      yield* recordPublishedObject(
        requestId,
        plan.indexObject.objectId,
        publishedIndex.destination,
      );
    }

    onPhase?.('sign');
    let descriptor: RegistrySnapshotDescriptorWireV1;
    const currentPlan = yield* awaitPort(runTransaction((transaction) => (
      registryPersistence.readSnapshot(transaction, plan.snapshot.snapshotId)
    )));
    if (currentPlan?.descriptor !== null && currentPlan?.descriptor !== undefined) {
      descriptor = currentPlan.descriptor;
    } else {
      let selectedKey: DymodSigningKey;
      try {
        selectedKey = signingKeys.getActiveSigningKey();
        descriptor = createEd25519RegistrySnapshotDescriptorSignerV1(selectedKey).sign({
          trustDomain: signingKeys.trustDomain,
          generation: plan.snapshot.generation,
          createdAtEpochMilliseconds: Date.parse(now()),
          contentBaseUrl,
          indexIdentity: {
            sha256: composition.verifiedIndex.identity.sha256,
            byteLength: composition.verifiedIndex.identity.byteLength,
          },
        }).descriptor;
      } catch (error) {
        throw signingConfigurationInvalid({ cause: error });
      }
    }
    return yield* awaitPort(runTransaction((transaction) => runPromise(Effect.gen(function* () {
      yield* awaitPort(beforeSnapshotReady?.(transaction));
      return yield* awaitPort(registryPersistence.recordSnapshotReady(transaction, {
        requestId,
        snapshotId: plan.snapshot.snapshotId,
        descriptorEnvelope: descriptor,
      }));
    }))));
  });

  const readSwitchState = Effect.fn('registry.publication.read-switch-state')(function* (
    requestId: string,
  ): Effect.fn.Return<RegistryPostCasReconciliationState, unknown> {
    return yield* awaitPort(runTransaction((transaction) => (
      registryPersistence.readPostCasReconciliationState(transaction, requestId)
    )));
  });

  const switchPointerAndFinalize = Effect.fn('registry.publication.switch-pointer-and-finalize')(function* <Result>(
    requestId: string,
    finalize: (
      snapshotId: string,
      currentEtag: string,
      recovery: 'committed' | 'recovered',
    ) => Promise<Result>,
    beforeCas?: () => Promise<Result | undefined>,
  ): Effect.fn.Return<Result, unknown> {
    const state = yield* readSwitchState(requestId);
    const descriptor = state.snapshot.descriptor;
    if (descriptor === null || state.snapshot.status !== 'ready') {
      throw snapshotNotReady();
    }
    const encoded = encodeRegistryCanonicalJson(
      registrySnapshotDescriptorWireSchemaV1,
      descriptor,
    );
    let observed = yield* readCurrentPointer();
    if (pointerMatchesDescriptor(observed, descriptor)) {
      return yield* awaitPort(finalize(
        state.snapshot.snapshotId,
        observed!.etag,
        'recovered',
      ));
    }
    if (!expectedPreviousPointerMatches(observed, state)) {
      throw pointerUncertain();
    }

    const skipped = yield* awaitPort(beforeCas?.());
    if (skipped !== undefined) return skipped;

    const write = yield* Effect.result<CurrentPointerWrite, unknown, never>(state.snapshot.previousSnapshotId === null
      ? portStep(() => currentPointerStore.createIfAbsent({
          body: Buffer.from(encoded.bytes),
          contentType: 'application/json',
          cacheControlMaxAge: REGISTRY_CURRENT_CACHE_MAX_AGE_SECONDS,
          maximumSizeInBytes: REGISTRY_SNAPSHOT_DESCRIPTOR_MAX_CANONICAL_BYTES,
        }))
      : portStep(() => currentPointerStore.compareAndSwap({
          body: Buffer.from(encoded.bytes),
          contentType: 'application/json',
          cacheControlMaxAge: REGISTRY_CURRENT_CACHE_MAX_AGE_SECONDS,
          maximumSizeInBytes: REGISTRY_SNAPSHOT_DESCRIPTOR_MAX_CANONICAL_BYTES,
          expectedEtag: state.snapshot.expectedCurrentEtag!,
        })));
    if (EffectResult.isFailure(write)) {
      // An uncertain write may still have committed: the fresh pointer decides.
      const error = write.failure;
      observed = yield* readCurrentPointer();
      if (pointerMatchesDescriptor(observed, descriptor)) {
        return yield* awaitPort(finalize(
          state.snapshot.snapshotId,
          observed!.etag,
          'recovered',
        ));
      }
      if (expectedPreviousPointerMatches(observed, state)) return yield* Effect.fail(error);
      return yield* Effect.fail(pointerUncertain({ cause: error }));
    }
    const writeStatus = write.success.status;
    observed = yield* readCurrentPointer();
    if (pointerMatchesDescriptor(observed, descriptor)) {
      return yield* awaitPort(finalize(
        state.snapshot.snapshotId,
        observed!.etag,
        writeStatus === 'conflict' ? 'recovered' : 'committed',
      ));
    }
    if (expectedPreviousPointerMatches(observed, state)) {
      throw serviceError(
        'REGISTRY_CURRENT_POINTER_CONFLICT',
        'infrastructure',
        true,
        'Registry current pointer update conflicted and can be retried',
      );
    }
    throw pointerUncertain();
  });

  return Object.freeze({
    loadCompositionBase,
    recordPublishedObject,
    projectOpeningDirectory,
    planAndSealRegistrySnapshot,
    switchPointerAndFinalize,
  });
}

export type RegistrySnapshotWriter<Transaction> = ReturnType<
  typeof createRegistrySnapshotWriter<Transaction>
>;
