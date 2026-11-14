import 'server-only';

import type { DymodSigningKey } from '@daoyuan/domain/dymod/signing';
import { encodeRegistryCanonicalJson, type RegistryIndex } from '@daoyuan/domain/registry/snapshot';
import {
  REGISTRY_SNAPSHOT_DESCRIPTOR_MAX_CANONICAL_BYTES,
  registrySnapshotDescriptorWireSchemaV1,
  type RegistrySnapshotDescriptorWireV1,
} from '@daoyuan/domain/registry/authority';
import { RELEASE_DOCUMENT_MAX_CANONICAL_BYTES } from '@daoyuan/domain/registry/snapshot-limits';
import { openingDirectoryLocator, verifyOpeningDirectoryCanonicalBytes, type VerifiedOpeningDirectoryV1 } from '@daoyuan/domain/registry/opening-directory';
import {
  readWorkshopBlobWithinLimit,
  type ServerOwnedBlobPathname,
} from '@daoyuan/blob/workshop';

import {
  composeRegistryBootstrapBaseV1,
  type RegistryIndexCompositionBaseV1,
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

const REGISTRY_CURRENT_CACHE_MAX_AGE_SECONDS = 60;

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

  async function loadCompositionBase(): Promise<Readonly<{
    base: RegistryIndexCompositionBaseV1;
    expectedPointer: CurrentPointerObservation | null;
  }>> {
    const current = await readVerifiedCurrentOrEmpty();
    if (current.kind === 'current') {
      return Object.freeze({
        base: Object.freeze({ kind: 'previous', verifiedIndex: current.verifiedIndex }),
        expectedPointer: current.pointer,
      });
    }
    const bootstrap = await composeRegistryBootstrapBaseV1({
      cardManifests: await loadCardManifests(),
      packages: [],
    });
    return Object.freeze({
      base: Object.freeze({
        kind: 'bootstrap',
        verifiedIndex: bootstrap.verifiedIndex,
      }),
      expectedPointer: null,
    });
  }

  async function recordPublishedObject(
    requestId: string,
    objectId: string,
    destination: Readonly<{ url: string; etag: string }>,
  ): Promise<void> {
    await runTransaction(async (transaction) => {
      await registryPersistence.recordObjectWritten(transaction, {
        requestId,
        objectId,
        url: destination.url,
        etag: destination.etag,
      });
      await registryPersistence.recordObjectVerified(transaction, { requestId, objectId });
    });
  }

  async function projectOpeningDirectory(
    index: RegistryIndex,
    incoming?: ReleasePublicationProjection,
  ): Promise<VerifiedOpeningDirectoryV1> {
    return composeRegistryOpeningDirectory({
      index,
      incoming: incoming === undefined ? undefined : {packageId: incoming.source.package.packageId, version: incoming.source.release.version, get bytes() { return incoming.verifiedDocument.identity.bytes; }},
      readReleaseDocument: async pathname => {
        const object = await blobPlatform.publicStore.get(pathname as ServerOwnedBlobPathname, {bodyTimeoutMs: 45_000});
        if (object === null) throw serviceError('REGISTRY_OPENING_DIRECTORY_SOURCE_UNAVAILABLE', 'source_integrity', true, 'An exact opening directory release is unavailable');
        return readWorkshopBlobWithinLimit(object, RELEASE_DOCUMENT_MAX_CANONICAL_BYTES);
      },
    });
  }

  async function planAndSealRegistrySnapshot(input: Readonly<{
    requestId: string;
    compositionBase: Awaited<ReturnType<typeof loadCompositionBase>>;
    composition: RegistryIndexPublicationCompositionV1;
    beforeIndexPublication?: (
      plan: PlanRegistryIndexSnapshotResult,
    ) => Promise<void>;
    beforeSnapshotReady?: (transaction: Transaction) => Promise<void>;
    onPhase?: (phase: RegistryExecutionPhase) => void;
  }>): Promise<RegistryPublicationSnapshotRead> {
    const {
      requestId,
      compositionBase,
      composition,
      beforeIndexPublication,
      beforeSnapshotReady,
      onPhase,
    } = input;
    const plan = await runTransaction((transaction) => (
      registryPersistence.planIndexSnapshot(transaction, {
        requestId,
        indexObjectId: generateId(),
        snapshotId: generateId(),
        indexSha256: composition.verifiedIndex.identity.sha256,
        indexByteLength: composition.verifiedIndex.identity.byteLength,
        openingDirectory: composition.verifiedIndex.current.openingDirectory === null ? null : { ...composition.verifiedIndex.current.openingDirectory, objectId: generateId() },
      })
    ));
    if (!planMatchesCompositionBase(plan, compositionBase.expectedPointer)) {
      throw pointerUncertain();
    }

    onPhase?.('publish_objects');
    await beforeIndexPublication?.(plan);
    if (plan.openingDirectoryObject !== null) {
      const directoryObject = plan.openingDirectoryObject;
      if (composition.kind !== 'snapshot_renewal' || directoryObject.status !== 'verified') {
        let directory: VerifiedOpeningDirectoryV1;
        if (composition.kind === 'snapshot_renewal') {
          const object = await blobPlatform.publicStore.get(directoryObject.pathname as ServerOwnedBlobPathname, {bodyTimeoutMs: 45_000});
          if (!object) throw serviceError('REGISTRY_OPENING_DIRECTORY_SOURCE_UNAVAILABLE', 'source_integrity', true, 'Opening directory is unavailable');
          directory = await verifyOpeningDirectoryCanonicalBytes(await readWorkshopBlobWithinLimit(object, directoryObject.canonicalByteLength), {sha256: directoryObject.canonicalSha256, byteLength: directoryObject.canonicalByteLength});
        } else {
          if (composition.openingDirectory === null) throw serviceError('REGISTRY_OPENING_DIRECTORY_SOURCE_INVALID', 'source_integrity', false, 'Opening directory is missing from the composition');
          directory = composition.openingDirectory;
        }
        if (openingDirectoryLocator(directory).pathname !== directoryObject.pathname) throw serviceError('REGISTRY_OPENING_DIRECTORY_SOURCE_INVALID', 'source_integrity', false, 'Opening directory identity diverged');
        const publishedDirectory = await publishOpeningDirectoryObjectV1({store: blobPlatform.publicStore, pathname: directoryObject.pathname as ServerOwnedBlobPathname, verifiedDirectory: directory});
        await recordPublishedObject(requestId, directoryObject.objectId, publishedDirectory.destination);
      }
    }

    // Renewal already verified these exact bytes while loading the durable
    // current head. Reuse the content-addressed object and only mint a fresh
    // generation/descriptor; no Blob rewrite is needed.
    if (
      composition.kind !== 'snapshot_renewal'
      || plan.indexObject.status !== 'verified'
    ) {
      const publishedIndex = await publishRegistryIndexObjectV1({
        store: blobPlatform.publicStore,
        pathname: plan.indexObject.pathname as ServerOwnedBlobPathname,
        verifiedIndex: composition.verifiedIndex,
      });
      await recordPublishedObject(
        requestId,
        plan.indexObject.objectId,
        publishedIndex.destination,
      );
    }

    onPhase?.('sign');
    let descriptor: RegistrySnapshotDescriptorWireV1;
    const currentPlan = await runTransaction((transaction) => (
      registryPersistence.readSnapshot(transaction, plan.snapshot.snapshotId)
    ));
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
    return runTransaction(async (transaction) => {
      await beforeSnapshotReady?.(transaction);
      return registryPersistence.recordSnapshotReady(transaction, {
        requestId,
        snapshotId: plan.snapshot.snapshotId,
        descriptorEnvelope: descriptor,
      });
    });
  }

  async function readSwitchState(
    requestId: string,
  ): Promise<RegistryPostCasReconciliationState> {
    return runTransaction((transaction) => (
      registryPersistence.readPostCasReconciliationState(transaction, requestId)
    ));
  }

  async function switchPointerAndFinalize<Result>(
    requestId: string,
    finalize: (
      snapshotId: string,
      currentEtag: string,
      recovery: 'committed' | 'recovered',
    ) => Promise<Result>,
    beforeCas?: () => Promise<Result | undefined>,
  ): Promise<Result> {
    const state = await readSwitchState(requestId);
    const descriptor = state.snapshot.descriptor;
    if (descriptor === null || state.snapshot.status !== 'ready') {
      throw snapshotNotReady();
    }
    const encoded = encodeRegistryCanonicalJson(
      registrySnapshotDescriptorWireSchemaV1,
      descriptor,
    );
    let observed = await readCurrentPointer();
    if (pointerMatchesDescriptor(observed, descriptor)) {
      return finalize(
        state.snapshot.snapshotId,
        observed!.etag,
        'recovered',
      );
    }
    if (!expectedPreviousPointerMatches(observed, state)) {
      throw pointerUncertain();
    }

    const skipped = await beforeCas?.();
    if (skipped !== undefined) return skipped;

    let writeStatus: 'created' | 'swapped' | 'conflict';
    try {
      const write = state.snapshot.previousSnapshotId === null
        ? await currentPointerStore.createIfAbsent({
            body: Buffer.from(encoded.bytes),
            contentType: 'application/json',
            cacheControlMaxAge: REGISTRY_CURRENT_CACHE_MAX_AGE_SECONDS,
            maximumSizeInBytes: REGISTRY_SNAPSHOT_DESCRIPTOR_MAX_CANONICAL_BYTES,
          })
        : await currentPointerStore.compareAndSwap({
            body: Buffer.from(encoded.bytes),
            contentType: 'application/json',
            cacheControlMaxAge: REGISTRY_CURRENT_CACHE_MAX_AGE_SECONDS,
            maximumSizeInBytes: REGISTRY_SNAPSHOT_DESCRIPTOR_MAX_CANONICAL_BYTES,
            expectedEtag: state.snapshot.expectedCurrentEtag!,
          });
      writeStatus = write.status;
    } catch (error) {
      observed = await readCurrentPointer();
      if (pointerMatchesDescriptor(observed, descriptor)) {
        return finalize(
          state.snapshot.snapshotId,
          observed!.etag,
          'recovered',
        );
      }
      if (expectedPreviousPointerMatches(observed, state)) throw error;
      throw pointerUncertain({ cause: error });
    }
    observed = await readCurrentPointer();
    if (pointerMatchesDescriptor(observed, descriptor)) {
      return finalize(
        state.snapshot.snapshotId,
        observed!.etag,
        writeStatus === 'conflict' ? 'recovered' : 'committed',
      );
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
  }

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
