import { createHash } from 'node:crypto';

import { canonicalizeJson } from '@daoyuan/schema/canonical-json';
import { loadPublishedCardManifest } from '@daoyuan/card-data/manifests';
import { describe, expect, it, vi } from 'vitest';

import type { RegistryPublicationContext } from './publication-context';
import {
  decodeRegistrySnapshotDescriptorCanonicalBytesV1,
  verifyRegistryIndexCanonicalBytes,
} from '@daoyuan/domain/registry/snapshot';
import { registrySnapshotDescriptorWireSchemaV1 } from '@daoyuan/domain/registry/authority';
import {
  registrySnapshotPublicationSourceCodec,
  type RegistrySnapshotPublicationSourceDataV5,
} from '@daoyuan/registry/domain/snapshot-publication';
import { DYMOD_ARTIFACT_MEDIA_TYPE } from '@daoyuan/domain/dymod/media-types';
import { identifyOpeningDirectory } from '@daoyuan/domain/registry/opening-directory';
import {
  WorkshopBlobReadLimitError,
  type ServerOwnedBlobPathname,
  type WorkshopBlobPlatformPort,
  type WorkshopRegistryCurrentPointerStorePort,
} from '@daoyuan/blob/workshop';

import { memoryPointerStore, memoryPublicStore, publicationKeys, unsupported } from '../../../testing/publication-stores';
import { createOpeningCatalog, openingPackageId, type OpeningCatalog } from '../../../testing/opening-catalog-fixture';
import { composeRegistryBootstrapBaseV1 } from './index-composer';
import { createRegistryCardManifestSetV1 } from './maintenance';
import type {
  RegistryPostCasReconciliationState,
  RegistryPublicationHeadRead,
  RegistryPublicationObjectRead,
  RegistryPublicationPersistence,
  RegistryPublicationRequestRead,
  RegistryPublicationSnapshotRead,
} from './persistence';
import { createWorkshopRegistryPublicationService } from './service';
import { createEd25519RegistrySnapshotDescriptorSignerV1 } from './signer';

const IDS = Object.freeze({
  previousRequest: '018f1000-0000-7000-8000-000000000001',
  previousIndex: '018f1000-0000-7000-8000-000000000002',
  previousSnapshot: '018f1000-0000-7000-8000-000000000003',
  request: '018f1000-0000-7000-8000-000000000004',
  index: '018f1000-0000-7000-8000-000000000006',
  snapshot: '018f1000-0000-7000-8000-000000000007',
});

const NOW = '2026-07-21T03:04:05.006Z';
const CONTENT_BASE = 'https://workshop-content.example/';
type Transaction = Readonly<{ id: number }>;
const failedLedgerWrite = new Error('post-CAS ledger write failed');
const failedPointerWrite = new Error('pointer write failed before commit');
type PointerMode = 'normal' | 'lost-response' | 'write-failed';

function sha256Canonical(value: unknown): string {
  return createHash('sha256').update(canonicalizeJson(value), 'utf8').digest('hex');
}

async function createHarness(options: Readonly<{
  source?: RegistrySnapshotPublicationSourceDataV5;
  basePackages?: Parameters<typeof composeRegistryBootstrapBaseV1>[0]['packages'];
  preparedBeforeHead?: boolean;
  pointerMode?: PointerMode;
  superseded?: boolean;
  finalizeFails?: boolean;
  /** Seeds the previous head with opening packages whose documents outweigh its directory. */
  openingCatalog?: boolean | Partial<Parameters<typeof createOpeningCatalog>[0]>;
  /** Records the previous head's opening directory object as written but not yet verified. */
  unverifiedOpeningDirectory?: boolean;
}> = {}) {
  const [v51, v52] = await Promise.all([
    loadPublishedCardManifest('5.1.0'),
    loadPublishedCardManifest('5.2.0'),
  ]);
  const catalog: OpeningCatalog | null = options.openingCatalog
    ? await createOpeningCatalog({
      packages: 3, readmeBytes: 4_096, cardManifests: [v51],
      ...(options.openingCatalog === true ? {} : options.openingCatalog),
    })
    : null;
  const base = catalog ?? await composeRegistryBootstrapBaseV1({
    cardManifests: [v51],
    packages: options.basePackages ?? [],
  });
  const directory = catalog?.directory ?? await identifyOpeningDirectory({schemaVersion: 1, data: {sources: [], presets: [], atoms: {}}});
  const directoryObjectId = '018f1000-0000-7000-8000-000000000098';
  const directoryPath = `workshop-static/registry/v1/opening-directories/${directory.identity.sha256}.json` as ServerOwnedBlobPathname;
  const sourceEnvelope = registrySnapshotPublicationSourceCodec.encode(
    options.source ?? {
      kind: 'card_manifests_changed',
      cardManifests: [v51, v52],
    },
  );

  const { signingKey, signingKeys, trustedPublicKeys } = publicationKeys();
  const signer = createEd25519RegistrySnapshotDescriptorSignerV1(signingKey);
  const previousDescriptor = signer.sign({
    trustDomain: 'preview',
    generation: '1',
    createdAtEpochMilliseconds: Date.parse('2026-07-20T03:04:05.006Z'),
    contentBaseUrl: CONTENT_BASE,
    indexIdentity: {
      sha256: base.verifiedIndex.identity.sha256,
      byteLength: base.verifiedIndex.identity.byteLength,
    },
  });

  const source = sourceEnvelope.data;
  if (source.kind === 'release_published') throw new Error('Expected a metadata source');
  let request: RegistryPublicationRequestRead = {
    requestId: IDS.request,
    environment: 'preview',
    trustDomain: 'preview',
    kind: source.kind,
    idempotencyKey: sourceEnvelope.data.kind === 'card_manifests_changed'
      ? `maintenance:v1:card-manifests:base:${options.preparedBeforeHead ? 'bootstrap' : previousDescriptor.identity.sha256}:target:${createRegistryCardManifestSetV1(sourceEnvelope.data.cardManifests).hash}:retry:initial`
      : `metadata:${sourceEnvelope.data.kind}:fixture`,
    packageRecordId: null,
    releaseId: null,
    releasePublicationId: null,
    plannedReleaseId: null,
    sourceAvailabilityRevision: null,
    sourceChangedAt: sourceEnvelope.data.kind === 'snapshot_renewal' ? previousDescriptor.descriptor.createdAt : NOW,
    sourceEnvelope,
    source,
    sourceHash: sha256Canonical(sourceEnvelope),
    status: 'pending',
    allocatedGeneration: null,
    failure: null,
    completedAt: null,
    createdAt: NOW,
    updatedAt: NOW,
  };
  const previousSnapshot: RegistryPublicationSnapshotRead = {
    snapshotId: IDS.previousSnapshot,
    requestId: IDS.previousRequest,
    previousSnapshotId: null,
    environment: 'preview',
    trustDomain: 'preview',
    generation: '1',
    sourceHash: 'a'.repeat(64),
    indexObjectId: IDS.previousIndex,
    openingDirectoryObjectId: directoryObjectId,
    indexPathname: previousDescriptor.descriptor.indexPath,
    indexSha256: previousDescriptor.descriptor.indexSha256,
    indexByteLength: previousDescriptor.descriptor.indexByteLength,
    status: 'published',
    descriptor: previousDescriptor.descriptor,
    descriptorHash: previousDescriptor.identity.sha256,
    expectedCurrentEtag: null,
    expectedHeadRevision: null,
    publishedPointerEtag: 'pointer-1',
    objectsVerifiedAt: NOW,
    publishedAt: NOW,
    failedAt: null,
    failure: null,
    recordedAt: NOW,
    updatedAt: NOW,
  };
  let snapshot: RegistryPublicationSnapshotRead | null = null;
  let head: RegistryPublicationHeadRead = {
    trustDomain: 'preview',
    environment: 'preview',
    snapshotId: previousSnapshot.snapshotId,
    generation: previousSnapshot.generation,
    indexPathname: previousSnapshot.indexPathname,
    indexSha256: previousSnapshot.indexSha256,
    descriptorHash: previousSnapshot.descriptorHash!,
    currentEtag: previousSnapshot.publishedPointerEtag!,
    revision: 0,
    updatedAt: NOW,
  };
  const objects = new Map<string, RegistryPublicationObjectRead>();
  const previousObject: RegistryPublicationObjectRead = {
    objectId: IDS.previousIndex,
    environment: 'preview',
    trustDomain: 'preview',
    storeIdentity: 'workshop-preview-blob-public',
    kind: 'index',
    releasePublicationId: null,
    plannedReleaseId: null,
    pathname: previousSnapshot.indexPathname,
    canonicalSha256: previousSnapshot.indexSha256,
    canonicalByteLength: previousSnapshot.indexByteLength,
    representationSha256: previousSnapshot.indexSha256,
    representationByteLength: previousSnapshot.indexByteLength,
    mediaType: 'application/json',
    contentEncoding: null,
    status: 'verified',
    url: `https://workshop-public.example/${previousSnapshot.indexPathname}`,
    etag: 'previous-index-etag',
    writtenAt: NOW,
    verifiedAt: NOW,
    createdAt: NOW,
    updatedAt: NOW,
  };
  objects.set(previousObject.objectId, previousObject);
  objects.set(directoryObjectId, {...previousObject, objectId: directoryObjectId, kind: 'opening_directory', pathname: directoryPath, canonicalSha256: directory.identity.sha256, canonicalByteLength: directory.identity.byteLength, representationSha256: directory.identity.sha256, representationByteLength: directory.identity.byteLength, url: `https://workshop-public.example/${directoryPath}`, ...(options.unverifiedOpeningDirectory ? {status: 'written' as const, verifiedAt: null} : {})});

  let transactionId = 0;
  const runTransaction = async <Result>(
    operation: (transaction: Transaction) => Promise<Result>,
  ): Promise<Result> => operation(Object.freeze({ id: ++transactionId }));
  let failFinalization = options.finalizeFails ?? false;
  const superseded = options.superseded ?? false;
  const registryPersistence = {
    lockNonterminalReleaseRequest: unsupported,
    prepareRequest: unsupported,
    startRequest: async (_transaction, requestId) => {
      if (request.requestId !== requestId || request.status === 'failed' || request.status === 'succeeded') return null;
      request = { ...request, status: 'running', allocatedGeneration: request.allocatedGeneration ?? '2' };
      return request;
    },
    isSuperseded: async () => superseded,
    readCurrentPackageSource: unsupported,
    completeWithoutPublishing: async () => {
      request = { ...request, status: 'succeeded' };
      if (snapshot !== null) snapshot = { ...snapshot, status: 'failed' };
      return true;
    },
    readPendingRequestIds: async () => request.status === 'pending' || request.status === 'running' ? [request.requestId] : [],
    readReadySnapshotRequestId: async () => snapshot?.status === 'ready' ? request.requestId : null,
    readRequest: async (_transaction, requestId) => (
      request.requestId === requestId ? request : null
    ),
    readRequestByIdempotencyKey: unsupported,
    readHead: async () => head,
    readSnapshotByRequest: async (_transaction, requestId) => (
      snapshot?.requestId === requestId ? snapshot : null
    ),
    readSnapshot: async (_transaction, snapshotId) => {
      if (snapshot?.snapshotId === snapshotId) return snapshot;
      return previousSnapshot.snapshotId === snapshotId ? previousSnapshot : null;
    },
    readReleaseDocumentObject: unsupported,
    planIndexSnapshot: async (_transaction, input) => {
      if (snapshot !== null) {
        return {
          changed: false,
          request,
          head,
          indexObject: objects.get(snapshot.indexObjectId)!,
          openingDirectoryObject: snapshot.openingDirectoryObjectId === null ? null : objects.get(snapshot.openingDirectoryObjectId)!,
          snapshot,
        };
      }
      const pathname = (
        `workshop-static/registry/v1/indexes/${input.indexSha256}.json`
      ) as ServerOwnedBlobPathname;
      const existing = [...objects.values()].find((candidate) => (
        candidate.kind === 'index'
        && candidate.canonicalSha256 === input.indexSha256
      ));
      const indexObject = existing ?? {
        ...previousObject,
        objectId: input.indexObjectId,
        pathname,
        canonicalSha256: input.indexSha256,
        canonicalByteLength: input.indexByteLength,
        representationSha256: input.indexSha256,
        representationByteLength: input.indexByteLength,
        status: 'planned' as const,
        url: null,
        etag: null,
        writtenAt: null,
        verifiedAt: null,
      };
      objects.set(indexObject.objectId, indexObject);
      let openingDirectoryObject: RegistryPublicationObjectRead | null = null;
      if (input.openingDirectory) {
        const locator = input.openingDirectory;
        openingDirectoryObject = [...objects.values()].find(object => object.kind === 'opening_directory' && object.canonicalSha256 === locator.sha256) ?? {
          ...previousObject, objectId: locator.objectId, kind: 'opening_directory', pathname: locator.pathname, canonicalSha256: locator.sha256, canonicalByteLength: locator.byteLength, representationSha256: locator.sha256, representationByteLength: locator.byteLength, status: 'planned', url: null, etag: null, writtenAt: null, verifiedAt: null,
        };
        objects.set(openingDirectoryObject.objectId, openingDirectoryObject);
      }
      const plannedSnapshot: RegistryPublicationSnapshotRead = {
        ...previousSnapshot,
        snapshotId: input.snapshotId,
        requestId: request.requestId,
        previousSnapshotId: previousSnapshot.snapshotId,
        generation: request.allocatedGeneration!,
        sourceHash: request.sourceHash,
        indexObjectId: indexObject.objectId,
        openingDirectoryObjectId: openingDirectoryObject?.objectId ?? null,
        indexPathname: pathname,
        indexSha256: input.indexSha256,
        indexByteLength: input.indexByteLength,
        status: 'building',
        descriptor: null,
        descriptorHash: null,
        expectedCurrentEtag: head.currentEtag,
        expectedHeadRevision: head.revision,
        publishedPointerEtag: null,
        objectsVerifiedAt: null,
        publishedAt: null,
        failedAt: null,
        failure: null,
      };
      snapshot = plannedSnapshot;
      return { changed: true, request, head, indexObject, openingDirectoryObject, snapshot: plannedSnapshot };
    },
    recordObjectWritten: async (_transaction, input) => {
      const object = objects.get(input.objectId);
      if (object === undefined) throw new Error('missing object');
      const written = {
        ...object,
        status: 'written' as const,
        url: input.url,
        etag: input.etag,
        writtenAt: NOW,
      };
      objects.set(input.objectId, written);
      return written;
    },
    recordObjectVerified: async (_transaction, input) => {
      const object = objects.get(input.objectId);
      if (object === undefined) throw new Error('missing object');
      const verified = { ...object, status: 'verified' as const, verifiedAt: NOW };
      objects.set(input.objectId, verified);
      return verified;
    },
    recordSnapshotReady: async (_transaction, input) => {
      if (snapshot === null) throw new Error('missing snapshot');
      const descriptor = registrySnapshotDescriptorWireSchemaV1.parse(
        input.descriptorEnvelope,
      );
      snapshot = {
        ...snapshot,
        status: 'ready',
        descriptor,
        descriptorHash: sha256Canonical(descriptor),
        objectsVerifiedAt: NOW,
      };
      return snapshot;
    },
    recordPreCasFailure: async (_transaction, input) => {
      if (request.requestId !== input.requestId) throw new Error('wrong request');
      request = { ...request, status: 'failed' };
      if (snapshot !== null) snapshot = { ...snapshot, status: 'failed' };
      return { changed: true };
    },
    readPostCasReconciliationState: async (): Promise<
      RegistryPostCasReconciliationState
    > => {
      if (snapshot === null) throw new Error('missing snapshot');
      return {
        state: request.status === 'succeeded'
          ? 'already_finalized'
          : 'ready_for_finalize',
        request,
        snapshot,
        expectedPreviousSnapshot: previousSnapshot,
        head,
      };
    },
    readReleasePackageProjection: unsupported,
    lockPackageWithdrawalReservation: unsupported,
    hasPublishedReleases: async () => true,
    readConsumerCacheRequests: unsupported,
    readConsumerCachePackages: unsupported,
    finalizePostCas: async (_transaction, input) => {
      if (failFinalization) {
        failFinalization = false;
        throw failedLedgerWrite;
      }
      if (snapshot === null || request.requestId !== input.requestId) {
        throw new Error('fence_lost');
      }
      const publishedSnapshot: RegistryPublicationSnapshotRead = {
        ...snapshot,
        status: 'published',
        publishedPointerEtag: input.currentEtag,
        publishedAt: NOW,
      };
      snapshot = publishedSnapshot;
      request = {
        ...request,
        status: 'succeeded',
        completedAt: NOW,
      };
      head = {
        ...head,
        snapshotId: publishedSnapshot.snapshotId,
        generation: publishedSnapshot.generation,
        indexPathname: publishedSnapshot.indexPathname,
        indexSha256: publishedSnapshot.indexSha256,
        descriptorHash: publishedSnapshot.descriptorHash!,
        currentEtag: input.currentEtag,
        revision: head.revision + 1,
      };
      return { changed: true, generation: publishedSnapshot.generation };
    },
  } satisfies RegistryPublicationPersistence<Transaction>;

  const { objects: publicObjects, reads: publicReads, seed, store } = memoryPublicStore();
  seed(previousSnapshot.indexPathname, base.verifiedIndex.identity.bytes);
  seed(directoryPath, directory.identity.bytes);
  for (const [pathname, bytes] of catalog?.documents ?? []) seed(pathname, bytes);
  const publicReadFailures = new Map<string, Error>();
  const put = vi.fn(store.put);
  const publicStore = {
    ...store,
    async get(pathname: ServerOwnedBlobPathname) {
      const result = await store.get(pathname);
      const failure = publicReadFailures.get(pathname);
      if (failure) throw failure;
      return result;
    },
    put,
  };
  const blobPlatform = {
    environment: 'preview',
    publicStore,
    privateStore: {
      access: 'private',
      get: unsupported,
      head: unsupported,
      put: unsupported,
      delete: unsupported,
    },
  } satisfies WorkshopBlobPlatformPort;

  const pointer = memoryPointerStore();
  pointer.commit(previousDescriptor.identity.bytes);
  const compareAndSwap = vi.fn<WorkshopRegistryCurrentPointerStorePort['compareAndSwap']>(async input => {
    if (options.pointerMode === 'write-failed') throw failedPointerWrite;
    const result = await pointer.store.compareAndSwap(input);
    if (result.status === 'swapped' && options.pointerMode === 'lost-response') {
      throw new Error('pointer response lost after commit');
    }
    return result;
  });
  const currentPointerStore = { ...pointer.store, createIfAbsent: unsupported, compareAndSwap };

  const publicationPersistence = new Proxy({}, {
    get: () => unsupported,
  }) as RegistryPublicationContext<Transaction>['publicationPersistence'];
  const generatedIds = [IDS.index, IDS.snapshot, IDS.previousIndex];
  let generatedIdIndex = 0;
  const loadCardManifests = vi.fn(async () => sourceEnvelope.data.kind === 'card_manifests_changed'
    ? sourceEnvelope.data.cardManifests
    : [v51, v52]);
  const service = createWorkshopRegistryPublicationService({
    registryPersistence,
    publicationPersistence,
    runTransaction,
    blobPlatform,
    currentPointerStore,
    signingKeys,
    trustedPublicKeys,
    contentBaseUrl: CONTENT_BASE,
    loadCardManifests,
    generateId: () => generatedIds[generatedIdIndex++]!,
    now: () => NOW,
  });

  return {
    service,
    put,
    compareAndSwap,
    loadCardManifests,

    getRequest: () => request,
    getSnapshot: () => snapshot,
    getHead: () => head,
    getPointer: () => pointer.current!,
    catalog,
    directoryPath,
    publicObjects,
    seed,
    publicReads,
    publicReadFailures,
  };
}

type Harness = Awaited<ReturnType<typeof createHarness>>;

/** A renewal of the bootstrap head the default harness publishes. */
async function bootstrapRenewalSource() {
  const bootstrap = await composeRegistryBootstrapBaseV1({
    cardManifests: [await loadPublishedCardManifest('5.1.0')],
    packages: [],
  });
  return {
    kind: 'snapshot_renewal' as const,
    indexIdentity: {
      sha256: bootstrap.verifiedIndex.identity.sha256,
      byteLength: bootstrap.verifiedIndex.identity.byteLength,
    },
  };
}

/** The opening directory sha256 the published Index of the new snapshot pins. */
async function publishedDirectorySha256(harness: Harness) {
  const stored = harness.publicObjects.get(harness.getSnapshot()!.indexPathname);
  return (await verifyRegistryIndexCanonicalBytes(stored!.bytes)).current.openingDirectory?.sha256;
}

/** Catalog ReleaseDocument pathnames the harness store served, sorted. */
function catalogDocumentReads(harness: Harness) {
  return harness.publicReads.filter((pathname) => harness.catalog!.documents.has(pathname)).sort();
}

/** The pathnames of the releases the catalog's opening directory selects, sorted. */
function selectedCatalogDocuments(catalog: OpeningCatalog) {
  return catalog.index.packages.flatMap((pkg) => (
    pkg.availability === 'available' ? [pkg.releases[0]!.releaseDocument.pathname] : []
  )).sort();
}

describe('Workshop Registry Queue writer', () => {
  it('publishes a frozen metadata mutation through the shared snapshot pipeline', async () => {
    const harness = await createHarness();

    await expect(harness.service.publishRequest(IDS.request)).resolves.toMatchObject({
      status: 'succeeded',
      requestId: IDS.request,
      kind: 'card_manifests_changed',
      generation: '2',
      recovery: 'committed',
    });

    expect(harness.getRequest().status).toBe('succeeded');
    expect(harness.getSnapshot()?.status).toBe('published');
    // The unchanged directory is the verified object the current Index pins.
    expect(harness.put.mock.calls.map(([input]) => input.pathname)).toEqual([harness.getSnapshot()!.indexPathname]);
  });

  it('republishes an unchanged opening directory whose object is not verified', async () => {
    const harness = await createHarness({ unverifiedOpeningDirectory: true });

    await expect(harness.service.publishRequest(IDS.request)).resolves.toMatchObject({ status: 'succeeded' });
    expect(harness.put.mock.calls.map(([input]) => input.pathname)).toEqual([harness.directoryPath, harness.getSnapshot()!.indexPathname]);
  });

  it('rejects queued CardManifest drift that became incompatible after the head advanced', async () => {
    const harness = await createHarness({
      preparedBeforeHead: true,
      source: {
        kind: 'card_manifests_changed',
        cardManifests: [await loadPublishedCardManifest('5.2.0')],
      },
      basePackages: [{
        packageId: 'dlc:daoyuan.requires_51',
        availability: 'withdrawn',
        releases: [{
          version: '1.0.0',
          artifact: { sha256: 'a'.repeat(64) },
          dependencies: { 'daoyuan.core': '5.1.0' },
          conflicts: {},
        }],
      }],
    });

    await expect(harness.service.publishRequest(IDS.request)).resolves.toMatchObject({
      status: 'failed',
      failure: { code: 'REGISTRY_MAINTENANCE_DRIFT_INCOMPATIBLE', phase: 'compose', retryable: false },
    });
    expect(harness.getRequest().status).toBe('failed');
    expect(harness.compareAndSwap).not.toHaveBeenCalled();
  });

  it('recovers a committed pointer when the CAS response is lost', async () => {
    const harness = await createHarness({ pointerMode: 'lost-response' });

    await expect(harness.service.publishRequest(IDS.request)).resolves.toMatchObject({
      status: 'succeeded',
      recovery: 'recovered',
    });
    expect(harness.getRequest().status).toBe('succeeded');
    expect(harness.compareAndSwap).toHaveBeenCalledTimes(1);
  });

  it('reports a failed pointer write as reconciliation without a pre-CAS failure', async () => {
    const harness = await createHarness({ pointerMode: 'write-failed' });
    const initialPointer = harness.getPointer();

    await expect(harness.service.publishRequest(IDS.request)).rejects.toBe(failedPointerWrite);
    expect(harness.compareAndSwap).toHaveBeenCalledTimes(1);
    expect(harness.getPointer()).toEqual(initialPointer);
    expect(harness.getRequest().status).toBe('running');
    expect(harness.getSnapshot()?.status).toBe('ready');
  });

  it('finalizes a successful R2 CAS after a DB failure even if the catalog target changed', async () => {
    const harness = await createHarness({ finalizeFails: true });
    const initialPointer = harness.getPointer();

    await expect(harness.service.publishRequest(IDS.request)).rejects.toBe(failedLedgerWrite);
    expect(harness.getPointer()).not.toEqual(initialPointer);
    expect(harness.getRequest().status).toBe('running');
    expect(harness.getSnapshot()?.status).toBe('ready');

    harness.loadCardManifests.mockResolvedValue([await loadPublishedCardManifest('5.1.0')]);
    await expect(harness.service.recoverReadySnapshot()).resolves.toMatchObject({
      status: 'succeeded', requestId: IDS.request, recovery: 'recovered',
    });
    expect(harness.getHead().currentEtag).toBe(harness.getPointer().etag);
    expect(harness.compareAndSwap).toHaveBeenCalledTimes(1);
  });

  it('records a safe pre-CAS failure, preserves current, and consumes the terminal item', async () => {
    const pointerBefore = await createHarness({
      source: {
        kind: 'release_yanked',
        packageId: 'dlc:daoyuan.missing',
        version: '1.0.0',
        releaseId: '018f1000-0000-7000-8000-000000000008',
        availabilityRevision: 1,
        availabilityUpdatedAt: NOW,
      },
    });
    const initialPointer = pointerBefore.getPointer();

    await expect(pointerBefore.service.publishRequest(IDS.request)).resolves.toMatchObject({
      status: 'failed',
      kind: 'release_yanked',
      failure: {
        code: 'REGISTRY_CONTENT_PROJECTION_INVALID',
        phase: 'compose',
        retryable: false,
      },
    });
    expect(pointerBefore.getRequest().status).toBe('failed');
    expect(pointerBefore.getPointer()).toEqual(initialPointer);
    await expect(pointerBefore.service.publishRequest(IDS.request)).resolves.toEqual({
      status: 'unchanged',
    });
  });

  it('renews the descriptor while reusing the verified Index object and bytes', async () => {
    const source = await bootstrapRenewalSource();
    const harness = await createHarness({ source });

    await expect(harness.service.publishRequest(IDS.request)).resolves.toMatchObject({
      status: 'succeeded',
      kind: 'snapshot_renewal',
      generation: '2',
    });
    expect(harness.put).not.toHaveBeenCalled();
    expect(harness.getHead().indexSha256).toBe(source.indexIdentity.sha256);
    const descriptor = await decodeRegistrySnapshotDescriptorCanonicalBytesV1(
      harness.getPointer().bytes,
    );
    expect(descriptor.wire).toMatchObject({
      generation: '2',
      indexSha256: source.indexIdentity.sha256,
    });
  });

  it('republishes the pinned opening directory when a renewal finds it unverified', async () => {
    const harness = await createHarness({ source: await bootstrapRenewalSource(), unverifiedOpeningDirectory: true });

    await expect(harness.service.publishRequest(IDS.request)).resolves.toMatchObject({
      status: 'succeeded', kind: 'snapshot_renewal',
    });
    expect(harness.put.mock.calls.map(([input]) => input.pathname)).toEqual([harness.directoryPath]);
  });

  it.each<Readonly<{ state: string; arrange: (harness: Harness) => void; error: unknown }>>([
    {
      state: 'absent',
      arrange: (harness) => { harness.publicObjects.delete(harness.directoryPath); },
      error: expect.objectContaining({ code: 'REGISTRY_OPENING_DIRECTORY_SOURCE_UNAVAILABLE', retryable: true }),
    },
    {
      state: 'oversized',
      arrange: (harness) => {
        const bytes = Uint8Array.from([...harness.publicObjects.get(harness.directoryPath)!.bytes, 0x20]);
        harness.seed(harness.directoryPath, bytes);
      },
      error: expect.any(WorkshopBlobReadLimitError),
    },
  ])('keeps a renewal retryable when its unverified opening directory is $state', async ({ arrange, error }) => {
    const harness = await createHarness({ source: await bootstrapRenewalSource(), unverifiedOpeningDirectory: true });
    arrange(harness);

    await expect(harness.service.publishRequest(IDS.request)).rejects.toEqual(error);
    expect(harness.getRequest().status).toBe('running');
    expect(harness.put).not.toHaveBeenCalled();
  });

  it('publishes a CardManifest change without rereading unchanged opening ReleaseDocuments', async () => {
    const harness = await createHarness({ openingCatalog: true });

    await expect(harness.service.publishRequest(IDS.request)).resolves.toMatchObject({
      status: 'succeeded', kind: 'card_manifests_changed',
    });
    expect(catalogDocumentReads(harness)).toEqual([]);
    expect(await publishedDirectorySha256(harness)).toBe(harness.catalog!.directory.identity.sha256);
    expect(harness.put.mock.calls.map(([input]) => input.pathname)).not.toContain(harness.directoryPath);
  });

  it.each(['absent', 'corrupt', 'oversized'] as const)('rebuilds from ReleaseDocuments when the previous directory is %s', async (state) => {
    const harness = await createHarness({ openingCatalog: true });
    const stored = harness.publicObjects.get(harness.directoryPath)!;
    if (state === 'absent') harness.publicObjects.delete(harness.directoryPath);
    else {
      const bytes = state === 'corrupt'
        ? Uint8Array.from(stored.bytes, (byte, position) => position === 0 ? 0x20 : byte)
        : Uint8Array.from([...stored.bytes, 0x20]);
      harness.seed(harness.directoryPath, bytes);
    }

    await expect(harness.service.publishRequest(IDS.request)).resolves.toMatchObject({ status: 'succeeded' });
    expect(catalogDocumentReads(harness)).toEqual(selectedCatalogDocuments(harness.catalog!));
    expect(await publishedDirectorySha256(harness)).toBe(harness.catalog!.directory.identity.sha256);
    // The rebuilt bytes match the pinned identity, but only a write restores the object.
    expect(harness.put.mock.calls.map(([input]) => input.pathname)).toContain(harness.directoryPath);
    expect(harness.publicObjects.get(harness.directoryPath)?.bytes).toEqual(harness.catalog!.directory.identity.bytes);
  });

  it.each<Readonly<{ fault: string; arrange: (harness: Harness) => unknown }>>([
    {
      fault: 'cannot be fetched',
      arrange: (harness) => {
        const failure = new Error('Previous opening directory read timed out');
        harness.publicReadFailures.set(harness.directoryPath, failure);
        return failure;
      },
    },
    {
      fault: 'streams past its declared size',
      arrange: (harness) => {
        const stored = harness.publicObjects.get(harness.directoryPath)!;
        harness.publicObjects.set(harness.directoryPath, { ...stored, bytes: Uint8Array.from([...stored.bytes, 0x20]) });
        return expect.any(WorkshopBlobReadLimitError);
      },
    },
  ])('keeps the request retryable when the previous directory $fault', async ({ arrange }) => {
    const harness = await createHarness({ openingCatalog: true });
    const failure = arrange(harness);

    await expect(harness.service.publishRequest(IDS.request)).rejects.toEqual(failure);
    expect(harness.getRequest().status).toBe('running');
    expect(harness.getSnapshot()).toBeNull();
    expect(catalogDocumentReads(harness)).toEqual([]);
  });

  it('fails a change whose opening directory exceeds its budget and keeps the current snapshot', async () => {
    const harness = await createHarness({
      // 600 openings of 16 KiB fit their ReleaseDocument but not the directory.
      openingCatalog: { packages: 1, largePresetsBefore: 600 },
      source: {
        kind: 'release_yanked',
        packageId: openingPackageId(0),
        version: '2.0.0',
        releaseId: '018f1000-0000-7000-8000-000000000008',
        availabilityRevision: 1,
        availabilityUpdatedAt: NOW,
      },
    });
    const pointer = harness.getPointer();

    await expect(harness.service.publishRequest(IDS.request)).resolves.toMatchObject({
      status: 'failed',
      failure: { code: 'REGISTRY_CONTENT_PROJECTION_INVALID', phase: 'compose', retryable: false },
    });
    expect(harness.getPointer()).toEqual(pointer);
    expect(harness.put).not.toHaveBeenCalled();
    expect(harness.compareAndSwap).not.toHaveBeenCalled();
  });

  it('fails a change that takes the Index over its byte budget and keeps the current snapshot', async () => {
    // These releases leave less than the CardManifest the change adds.
    const releaseCount = 21_950;
    const publisherId = `pub_v1_${'a'.repeat(32)}`;
    const harness = await createHarness({ basePackages: [{
      packageId: `mod:${publisherId}.budget_fixture`, type: 'mod', availability: 'available',
      publisher: { publisherId, currentDisplayName: 'Budget publisher', currentAvatarUrl: null },
      releases: Array.from({ length: releaseCount }, (_, index) => {
        const version = `${releaseCount - index}.0.0`;
        return {
          version, availability: 'available', displayName: 'Budget fixture', summary: '道'.repeat(120), tags: [],
          publishedAt: NOW, dependencies: { 'daoyuan.core': '*' }, conflicts: {}, thumbnail: null,
          counts: { dependencies: 1, conflicts: 0, worldbookEntries: 1, characterEntries: 0, regexEntries: 0, styles: 0, assets: 0 },
          artifact: { sha256: 'b'.repeat(64), byteLength: 512, mediaType: DYMOD_ARTIFACT_MEDIA_TYPE },
          releaseDocument: {
            pathname: `packages/018f1000-0000-7000-8000-000000000010/releases/${version}/release-document.json`,
            sha256: 'c'.repeat(64), byteLength: 256, mediaType: 'application/json',
          },
        };
      }),
    }] });
    const pointer = harness.getPointer();

    await expect(harness.service.publishRequest(IDS.request)).resolves.toMatchObject({
      status: 'failed',
      failure: { code: 'REGISTRY_CONTENT_PROJECTION_INVALID', phase: 'compose', retryable: false },
    });
    expect(harness.getPointer()).toEqual(pointer);
    expect(harness.put).not.toHaveBeenCalled();
    expect(harness.compareAndSwap).not.toHaveBeenCalled();
  }, 30_000);

  it('settles a superseded availability revision without creating a snapshot', async () => {
    const harness = await createHarness({
      source: {
        kind: 'release_yanked',
        packageId: 'dlc:daoyuan.missing',
        version: '1.0.0',
        releaseId: '018f1000-0000-7000-8000-000000000008',
        availabilityRevision: 1,
        availabilityUpdatedAt: NOW,
      },
      superseded: true,
    });
    await expect(harness.service.publishRequest(IDS.request)).resolves.toEqual({ status: 'unchanged' });
    expect(harness.getRequest().status).toBe('succeeded');
    expect(harness.compareAndSwap).not.toHaveBeenCalled();
  });
});
