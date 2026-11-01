import 'server-only';

import type { DymodSigningKey } from '@daoyuan/domain/dymod/signing';
import type { PublicationExecutionFenceV1 } from '@daoyuan/publication/domain';
import {
  REGISTRY_SNAPSHOT_DESCRIPTOR_MAX_CANONICAL_BYTES,
  RELEASE_DOCUMENT_MAX_CANONICAL_BYTES,
  encodeRegistryCanonicalJson,
  registrySnapshotDescriptorWireSchemaV1,
  type RegistrySnapshotDescriptorWireV1,
  type RegistryIndex,
} from '@daoyuan/domain/registry/snapshot';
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
import type { RegistryMetadataQueueDrainResult } from './metadata-queue';
import {
  publishOpeningDirectoryObjectV1,
  publishRegistryIndexObjectV1,
} from './object-publisher';
import { composeRegistryOpeningDirectory } from './opening-directory-composer';
import type {
  PlanRegistryIndexSnapshotResult,
  RegistryPostCasReconciliationState,
  RegistryPublicationFence,
  RegistryPublicationRequestRead,
  RegistryPublicationSnapshotRead,
} from './persistence';
import type { RegistryPublicationContext } from './publication-context';
import type { ReleasePublicationProjection } from './release-projection';
import {
  pointerUncertain,
  serviceError,
  signingConfigurationInvalid,
  snapshotNotReady,
  unwrapPublicationResult,
  type RegistryExecutionPhase,
} from './service-failure';
import { createEd25519RegistrySnapshotDescriptorSignerV1 } from './signer';
import {
  pointerMatchesDescriptor,
  type CurrentPointerObservation,
  type VerifiedRegistryReader,
} from './verified-current';

const REGISTRY_CLAIM_LEASE_SECONDS = 10 * 60;
const REGISTRY_CURRENT_CACHE_MAX_AGE_SECONDS = 60;
const REGISTRY_QUEUE_OBSERVATION_INTERVAL_MILLISECONDS = 60_000;
const REGISTRY_QUEUE_LEASE_MARGIN_MILLISECONDS = 1_000;
const REGISTRY_QUEUE_MINIMUM_WAIT_MILLISECONDS = 1_000;


function publicationClaimedBy(attemptId: string): string {
  return `release-publication:${attemptId}`;
}

export type ClaimedRegistryRequest = Readonly<{
  fence: RegistryPublicationFence;
  request: RegistryPublicationRequestRead & Readonly<{
    status: 'running';
    allocatedGeneration: string;
    claimToken: string;
    claimedBy: string;
    leaseExpiresAt: string;
  }>;
}>;

function registryQueueRetryAfterMilliseconds(
  leaseExpiresAt: string | null,
  observedAt: string,
): number {
  if (leaseExpiresAt === null) {
    return REGISTRY_QUEUE_OBSERVATION_INTERVAL_MILLISECONDS;
  }
  const leaseExpiration = Date.parse(leaseExpiresAt);
  const observation = Date.parse(observedAt);
  if (!Number.isFinite(leaseExpiration) || !Number.isFinite(observation)) {
    return REGISTRY_QUEUE_OBSERVATION_INTERVAL_MILLISECONDS;
  }
  if (leaseExpiration <= observation) {
    return REGISTRY_QUEUE_OBSERVATION_INTERVAL_MILLISECONDS;
  }
  return Math.min(
    REGISTRY_QUEUE_OBSERVATION_INTERVAL_MILLISECONDS,
    Math.max(
      REGISTRY_QUEUE_MINIMUM_WAIT_MILLISECONDS,
      leaseExpiration - observation + REGISTRY_QUEUE_LEASE_MARGIN_MILLISECONDS,
    ),
  );
}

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

export function expectedPreviousPointerMatches(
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

/** Claims Registry requests, seals snapshots and switches the current pointer. */
export function createRegistrySnapshotWriter<Transaction>(
  context: RegistryPublicationContext<Transaction>,
  reader: VerifiedRegistryReader<Transaction>,
) {
  const {
    registryPersistence,
    publicationPersistence,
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

  async function claimRequest(
    registryRequestId: string,
    publicationFence: PublicationExecutionFenceV1,
  ): Promise<ClaimedRegistryRequest> {
    const observation = await runTransaction(async (transaction) => {
      unwrapPublicationResult(await publicationPersistence.renewLease(
        transaction,
        publicationFence,
      ));
      const observedAt = await publicationPersistence.readStatementTimestamp(
        transaction,
      );
      const claimed = await registryPersistence.claimNextRequest(transaction, {
        environment: blobPlatform.environment,
        trustDomain: signingKeys.trustDomain,
        claimedBy: publicationClaimedBy(publicationFence.attemptId),
        // The execution attempt, not the durable request, owns the fence. A
        // later Workflow retry must receive a different token so the expired
        // executor cannot keep mutating Registry ledgers after takeover.
        claimToken: publicationFence.attemptId,
        leaseSeconds: REGISTRY_CLAIM_LEASE_SECONDS,
        claimScope: 'release',
        expectedRequestId: registryRequestId,
      });
      return Object.freeze({ claimed, observedAt });
    });
    const { claimed, observedAt } = observation;
    if (claimed.status === 'reconciliation_required') {
      throw serviceError(
        'REGISTRY_RELEASE_REQUEST_RECONCILIATION_REQUIRED',
        'finalization',
        true,
        'Registry release request history requires reconciliation',
      );
    }
    if (claimed.status !== 'claimed') {
      throw serviceError(
        'REGISTRY_PUBLICATION_QUEUE_BUSY',
        'infrastructure',
        true,
        'Registry publication is waiting for the current writer',
        {
          retryAfterMs: registryQueueRetryAfterMilliseconds(
            claimed.status === 'busy' ? claimed.leaseExpiresAt : null,
            observedAt,
          ),
        },
      );
    }
    return Object.freeze({
      fence: Object.freeze({
        requestId: claimed.claim.request.requestId,
        claimToken: claimed.claim.request.claimToken,
      }),
      request: claimed.claim.request,
    });
  }

  type QueueClaimOutcome =
    | ClaimedRegistryRequest
    | Extract<RegistryMetadataQueueDrainResult, { status: 'empty' | 'blocked' }>;

  /**
   * Claims a non-release Registry request under a fresh token. A busy queue is
   * reported as blocked; release reconciliation handoffs and unexpected
   * requests are integrity failures for these claimants.
   */
  async function claimQueuedRequest(input: Readonly<{
    claimedBy: string;
    scope:
      | Readonly<{ claimScope: 'metadata' }>
      | Readonly<{ claimScope: 'renewal'; expectedRequestId: string }>;
    invalidCode: string;
    reconciliationMessage: string;
    unexpectedRequestMessage: string;
    accepts: (request: ClaimedRegistryRequest['request']) => boolean;
  }>): Promise<QueueClaimOutcome> {
    const claimToken = generateId();
    const claimed = await runTransaction((transaction) => (
      registryPersistence.claimNextRequest(transaction, {
        environment: blobPlatform.environment,
        trustDomain: signingKeys.trustDomain,
        claimedBy: input.claimedBy,
        claimToken,
        leaseSeconds: REGISTRY_CLAIM_LEASE_SECONDS,
        ...input.scope,
      })
    ));
    if (claimed.status === 'empty') {
      return Object.freeze({ status: 'empty' as const });
    }
    if (claimed.status === 'reconciliation_required') {
      throw serviceError(
        input.invalidCode,
        'source_integrity',
        false,
        input.reconciliationMessage,
      );
    }
    if (claimed.status === 'busy') {
      return Object.freeze({
        status: 'blocked' as const,
        requestId: claimed.requestId,
        kind: claimed.kind,
        reason: claimed.kind === 'release_published'
          ? 'release_workflow' as const
          : 'active_writer' as const,
        leaseExpiresAt: claimed.leaseExpiresAt,
      });
    }
    if (!input.accepts(claimed.claim.request)) {
      throw serviceError(
        input.invalidCode,
        'source_integrity',
        false,
        input.unexpectedRequestMessage,
      );
    }
    return Object.freeze({
      fence: Object.freeze({
        requestId: claimed.claim.request.requestId,
        claimToken: claimed.claim.request.claimToken,
      }),
      request: claimed.claim.request,
    });
  }

  function claimNextMetadataRequest(): Promise<QueueClaimOutcome> {
    return claimQueuedRequest({
      claimedBy: 'registry-metadata-drainer',
      scope: { claimScope: 'metadata' },
      invalidCode: 'REGISTRY_METADATA_CLAIM_INVALID',
      reconciliationMessage:
        'The metadata drainer received a release reconciliation handoff',
      unexpectedRequestMessage: 'The metadata drainer claimed a release-owned request',
      accepts: (request) => request.kind !== 'release_published',
    });
  }

  function claimPreparedSnapshotRenewal(requestId: string): Promise<QueueClaimOutcome> {
    return claimQueuedRequest({
      claimedBy: 'registry-descriptor-renewer',
      scope: { claimScope: 'renewal', expectedRequestId: requestId },
      invalidCode: 'REGISTRY_RENEWAL_CLAIM_INVALID',
      reconciliationMessage:
        'Descriptor renewal received a release reconciliation handoff',
      unexpectedRequestMessage: 'Descriptor renewal claimed a different Registry request',
      accepts: (request) => (
        request.requestId === requestId && request.kind === 'snapshot_renewal'
      ),
    });
  }

  async function renewRegistryClaim(
    fence: RegistryPublicationFence,
    claimedBy: string,
  ): Promise<void> {
    await runTransaction((transaction) => registryPersistence.renewClaim(
      transaction,
      {
        ...fence,
        claimedBy,
        leaseSeconds: REGISTRY_CLAIM_LEASE_SECONDS,
      },
    ));
  }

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
    fence: RegistryPublicationFence,
    objectId: string,
    destination: Readonly<{ url: string; etag: string }>,
  ): Promise<void> {
    await runTransaction(async (transaction) => {
      await registryPersistence.recordObjectWritten(transaction, {
        fence,
        objectId,
        url: destination.url,
        etag: destination.etag,
      });
      await registryPersistence.recordObjectVerified(transaction, { fence, objectId });
    });
  }

  async function projectOpeningDirectory(
    index: RegistryIndex,
    claimed: ClaimedRegistryRequest,
    incoming?: ReleasePublicationProjection,
  ): Promise<VerifiedOpeningDirectoryV1> {
    return composeRegistryOpeningDirectory({
      index,
      incoming: incoming === undefined ? undefined : {packageId: incoming.source.package.packageId, version: incoming.source.release.version, get bytes() { return incoming.verifiedDocument.identity.bytes; }},
      beforeBatch: () => renewRegistryClaim(claimed.fence, claimed.request.claimedBy),
      readReleaseDocument: async pathname => {
        const object = await blobPlatform.publicStore.get(pathname as ServerOwnedBlobPathname, {bodyTimeoutMs: 45_000});
        if (object === null) throw serviceError('REGISTRY_OPENING_DIRECTORY_SOURCE_UNAVAILABLE', 'source_integrity', true, 'An exact opening directory release is unavailable');
        return readWorkshopBlobWithinLimit(object, RELEASE_DOCUMENT_MAX_CANONICAL_BYTES);
      },
    });
  }

  async function planAndSealRegistrySnapshot(input: Readonly<{
    claimed: ClaimedRegistryRequest;
    compositionBase: Awaited<ReturnType<typeof loadCompositionBase>>;
    composition: RegistryIndexPublicationCompositionV1;
    beforeIndexPublication?: (
      plan: PlanRegistryIndexSnapshotResult,
    ) => Promise<void>;
    beforeSnapshotReady?: (transaction: Transaction) => Promise<void>;
    onPhase?: (phase: RegistryExecutionPhase) => void;
  }>): Promise<RegistryPublicationSnapshotRead> {
    const {
      claimed,
      compositionBase,
      composition,
      beforeIndexPublication,
      beforeSnapshotReady,
      onPhase,
    } = input;
    const plan = await runTransaction((transaction) => (
      registryPersistence.planIndexSnapshot(transaction, {
        fence: claimed.fence,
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
        await renewRegistryClaim(claimed.fence, claimed.request.claimedBy);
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
        await recordPublishedObject(claimed.fence, directoryObject.objectId, publishedDirectory.destination);
      }
    }

    // Renewal already verified these exact bytes while loading the durable
    // current head. Reuse the content-addressed object and only mint a fresh
    // generation/descriptor; no Blob rewrite is needed.
    if (
      composition.kind !== 'snapshot_renewal'
      || plan.indexObject.status !== 'verified'
    ) {
      await renewRegistryClaim(claimed.fence, claimed.request.claimedBy);
      const publishedIndex = await publishRegistryIndexObjectV1({
        store: blobPlatform.publicStore,
        pathname: plan.indexObject.pathname as ServerOwnedBlobPathname,
        verifiedIndex: composition.verifiedIndex,
      });
      await recordPublishedObject(
        claimed.fence,
        plan.indexObject.objectId,
        publishedIndex.destination,
      );
    }

    onPhase?.('sign');
    await renewRegistryClaim(claimed.fence, claimed.request.claimedBy);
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
        fence: claimed.fence,
        snapshotId: plan.snapshot.snapshotId,
        descriptorEnvelope: descriptor,
      });
    });
  }

  async function readSwitchState(
    fence: RegistryPublicationFence,
  ): Promise<RegistryPostCasReconciliationState> {
    return runTransaction((transaction) => (
      registryPersistence.readPostCasReconciliationState(transaction, fence)
    ));
  }

  async function switchPointerAndFinalize<Result>(
    registryFence: RegistryPublicationFence,
    claimedBy: string,
    finalize: (
      snapshotId: string,
      currentEtag: string,
      recovery: 'committed' | 'recovered',
    ) => Promise<Result>,
  ): Promise<Result> {
    const state = await readSwitchState(registryFence);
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

    await renewRegistryClaim(registryFence, claimedBy);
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
    claimRequest,
    claimNextMetadataRequest,
    claimPreparedSnapshotRenewal,
    renewRegistryClaim,
    loadCompositionBase,
    recordPublishedObject,
    projectOpeningDirectory,
    planAndSealRegistrySnapshot,
    readSwitchState,
    switchPointerAndFinalize,
  });
}

export type RegistrySnapshotWriter<Transaction> = ReturnType<
  typeof createRegistrySnapshotWriter<Transaction>
>;
