import { createHash, generateKeyPairSync } from 'node:crypto';

import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import { loadPublishedCardManifest } from '@daoyuan/card-data/manifests';
import { describe, expect, it, vi } from 'vitest';

import type { DymodSigningKeyring } from '@daoyuan/domain/dymod/signing';
import type { DymodTrustedPublicKeyRegistry } from '@daoyuan/domain/dymod/signing';
import type { RegistryPublicationContext } from './publication-context';
import {
  workshopRegistryPublicationBusinessPort,
} from '@daoyuan/publication/server/registry-publication-business-port';
import {
  decodeRegistrySnapshotDescriptorCanonicalBytesV1,
  verifyRegistryIndexCanonicalBytes,
} from '@daoyuan/domain/registry/snapshot';
import { registrySnapshotDescriptorWireSchemaV1 } from '@daoyuan/domain/registry/authority';
import {
  registrySnapshotPublicationSourceCodec,
  type RegistrySnapshotPublicationSourceDataV5,
} from '@daoyuan/registry/domain/snapshot-publication';
import { identifyOpeningDirectory } from '@daoyuan/domain/registry/opening-directory';
import {
  WorkshopBlobReadLimitError,
  type PutWorkshopBlobInput,
  type ServerOwnedBlobPathname,
  type WorkshopBlobMetadata,
  type WorkshopBlobPlatformPort,
  type WorkshopBlobRead,
  type WorkshopBlobStorePort,
  type WorkshopRegistryCurrentPointerStorePort,
} from '@daoyuan/blob/workshop';

import { createOpeningCatalog, type OpeningCatalog } from '../../../testing/opening-catalog-fixture';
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
type PointerMode = 'normal' | 'lost-response' | 'write-failed';

function sha256Canonical(value: unknown): string {
  return createHash('sha256').update(requireCanonicalJson(value), 'utf8').digest('hex');
}

function bytesFromBody(body: PutWorkshopBlobInput['body']): Uint8Array<ArrayBuffer> {
  if (typeof body === 'string') return new TextEncoder().encode(body);
  if (Buffer.isBuffer(body)) return Uint8Array.from(body);
  if (body instanceof ArrayBuffer) return new Uint8Array(body);
  throw new TypeError('Test store accepts only bounded byte bodies');
}

function readable<Access extends 'public' | 'private'>(
  bytes: Uint8Array,
  metadata: WorkshopBlobMetadata<Access>,
): WorkshopBlobRead<Access> {
  return {
    stream: new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(Uint8Array.from(bytes));
        controller.close();
      },
    }),
    metadata,
  };
}

function publicMetadata(
  pathname: ServerOwnedBlobPathname,
  bytes: Uint8Array,
): WorkshopBlobMetadata<'public'> {
  const url = `https://workshop-public.example/${pathname}`;
  return {
    pathname,
    url,
    downloadUrl: `${url}?download=1`,
    contentType: 'application/json',
    contentDisposition: 'inline',
    cacheControl: 'public, max-age=31536000',
    etag: `public-${createHash('sha256').update(bytes).digest('hex')}`,
    size: bytes.byteLength,
    uploadedAt: new Date(NOW),
  };
}

function privateMetadata(
  bytes: Uint8Array,
  etag: string,
): WorkshopBlobMetadata<'private'> {
  return {
    pathname: 'workshop-private/registry/v1/current.json',
    url: 'https://private.example/current.json',
    contentType: 'application/json',
    contentDisposition: 'inline',
    cacheControl: 'private, no-store',
    etag,
    size: bytes.byteLength,
    uploadedAt: new Date(NOW),
  };
}

function unsupported(): Promise<never> {
  return Promise.reject(new Error('Unexpected test port operation'));
}

async function createHarness(options: Readonly<{
  source?: RegistrySnapshotPublicationSourceDataV5;
  basePackages?: Parameters<typeof composeRegistryBootstrapBaseV1>[0]['packages'];
  preparedBeforeHead?: boolean;
  pointerMode?: PointerMode;
  superseded?: boolean;
  finalizeFails?: boolean;
  /** Seeds the previous head with opening packages whose documents outweigh its directory. */
  openingCatalog?: boolean;
  /** Records the previous head's opening directory object as written but not yet verified. */
  unverifiedOpeningDirectory?: boolean;
}> = {}) {
  const [v51, v52] = await Promise.all([
    loadPublishedCardManifest('5.1.0'),
    loadPublishedCardManifest('5.2.0'),
  ]);
  const catalog: OpeningCatalog | null = options.openingCatalog
    ? await createOpeningCatalog({ packages: 3, readmeBytes: 4_096, cardManifests: [v51] })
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

  const keyPair = generateKeyPairSync('ed25519');
  const signingKey = Object.freeze({
    trustDomain: 'preview' as const,
    keyId: 'preview-registry-v1',
    privateKey: keyPair.privateKey,
  });
  const signingKeys: DymodSigningKeyring = Object.freeze({
    trustDomain: 'preview',
    activeKeyId: signingKey.keyId,
    keyIds: [signingKey.keyId],
    getActiveSigningKey: () => signingKey,
    getSigningKey: (keyId) => keyId === signingKey.keyId ? signingKey : undefined,
    requireSigningKey: (keyId) => {
      if (keyId === signingKey.keyId) return signingKey;
      throw new Error('missing key');
    },
  });
  const trustedPublicKeys: DymodTrustedPublicKeyRegistry = Object.freeze({
    trustDomain: 'preview',
    keyIds: [signingKey.keyId],
    getPublicKey: (keyId) => keyId === signingKey.keyId
      ? keyPair.publicKey
      : undefined,
  });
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

  let request: RegistryPublicationRequestRead = {
    requestId: IDS.request,
    environment: 'preview',
    trustDomain: 'preview',
    kind: sourceEnvelope.data.kind,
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
    source: sourceEnvelope.data,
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
    readObject: async (_transaction, objectId) => objects.get(objectId) ?? null,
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
        indexObject: objects.get(snapshot.indexObjectId)!,
        releaseDocumentObject: null,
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
        throw new Error('post-CAS ledger write failed');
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

  const publicObjects = new Map<string, Readonly<{
    bytes: Uint8Array;
    metadata: WorkshopBlobMetadata<'public'>;
  }>>();
  const previousPath = previousSnapshot.indexPathname as ServerOwnedBlobPathname;
  publicObjects.set(previousPath, {
    bytes: Uint8Array.from(base.verifiedIndex.identity.bytes),
    metadata: publicMetadata(previousPath, base.verifiedIndex.identity.bytes),
  });
  publicObjects.set(directoryPath, {bytes: directory.identity.bytes, metadata: publicMetadata(directoryPath, directory.identity.bytes)});
  for (const [pathname, bytes] of catalog?.documents ?? []) {
    publicObjects.set(pathname, { bytes, metadata: publicMetadata(pathname as ServerOwnedBlobPathname, bytes) });
  }
  const publicReads: string[] = [];
  const publicReadFailures = new Map<string, Error>();
  const put = vi.fn<WorkshopBlobStorePort<'public'>['put']>(async (input) => {
    const bytes = bytesFromBody(input.body);
    const metadata = publicMetadata(input.pathname, bytes);
    publicObjects.set(input.pathname, { bytes: Uint8Array.from(bytes), metadata });
    return {
      pathname: metadata.pathname,
      url: metadata.url,
      downloadUrl: metadata.downloadUrl,
      contentType: metadata.contentType,
      contentDisposition: metadata.contentDisposition,
      etag: metadata.etag,
    };
  });
  const publicStore = {
    access: 'public',
    get: async (pathname) => {
      publicReads.push(pathname);
      const failure = publicReadFailures.get(pathname);
      if (failure !== undefined) throw failure;
      const stored = publicObjects.get(pathname);
      return stored === undefined
        ? null
        : readable<'public'>(stored.bytes, stored.metadata);
    },
    head: async (pathname) => publicObjects.get(pathname)?.metadata ?? null,
    put,
    delete: async (pathname) => { publicObjects.delete(pathname); },
  } satisfies WorkshopBlobStorePort<'public'>;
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

  let pointer = {
    bytes: Uint8Array.from(previousDescriptor.identity.bytes),
    etag: 'pointer-1',
  };
  let pointerSequence = 1;
  const compareAndSwap = vi.fn<
    WorkshopRegistryCurrentPointerStorePort['compareAndSwap']
  >(async (input) => {
    if (input.expectedEtag !== pointer.etag) return { status: 'conflict' as const };
    if (options.pointerMode === 'write-failed') {
      throw new Error('pointer write failed before commit');
    }
    pointer = {
      bytes: bytesFromBody(input.body),
      etag: `pointer-${++pointerSequence}`,
    };
    if (options.pointerMode === 'lost-response') {
      throw new Error('pointer response lost after commit');
    }
    return {
      status: 'swapped' as const,
      blob: {
        pathname: 'workshop-private/registry/v1/current.json',
        url: 'https://private.example/current.json',
        contentType: 'application/json',
        contentDisposition: 'inline',
        etag: pointer.etag,
      },
    };
  });
  const currentPointerStore = {
    readFresh: async () => readable<'private'>(
      pointer.bytes,
      privateMetadata(pointer.bytes, pointer.etag),
    ),
    createIfAbsent: unsupported,
    compareAndSwap,
  } satisfies WorkshopRegistryCurrentPointerStorePort;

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
    publicationBusiness: workshopRegistryPublicationBusinessPort,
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
    getPointer: () => pointer,
    catalog,
    directoryPath,
    publicObjects,
    publicReads,
    publicReadFailures,
  };
}

type Harness = Awaited<ReturnType<typeof createHarness>>;

/** A renewal of the bootstrap head the default harness publishes. */
async function bootstrapRenewalSource(): Promise<RegistrySnapshotPublicationSourceDataV5> {
  const bootstrap = await composeRegistryBootstrapBaseV1({
    cardManifests: [await loadPublishedCardManifest('5.1.0')],
    packages: [],
  });
  return {
    kind: 'snapshot_renewal',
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
    expect(harness.put).toHaveBeenCalledTimes(2);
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
      failure: { code: 'REGISTRY_MAINTENANCE_CATALOG_INVALID', phase: 'compose', retryable: false },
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

    await expect(harness.service.publishRequest(IDS.request)).rejects.toThrow('pointer write failed before commit');
    expect(harness.compareAndSwap).toHaveBeenCalledTimes(1);
    expect(harness.getPointer()).toEqual(initialPointer);
    expect(harness.getRequest().status).toBe('running');
    expect(harness.getSnapshot()?.status).toBe('ready');
  });

  it('finalizes a successful R2 CAS after a DB failure even if the catalog target changed', async () => {
    const harness = await createHarness({ finalizeFails: true });
    const initialPointer = harness.getPointer();

    await expect(harness.service.publishRequest(IDS.request)).rejects.toThrow('post-CAS ledger write failed');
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
    const bootstrap = await Promise.all([
      loadPublishedCardManifest('5.1.0'),
    ]).then((cardManifests) => composeRegistryBootstrapBaseV1({
      cardManifests,
      packages: [],
    }));
    const harness = await createHarness({
      source: {
        kind: 'snapshot_renewal',
        indexIdentity: {
          sha256: bootstrap.verifiedIndex.identity.sha256,
          byteLength: bootstrap.verifiedIndex.identity.byteLength,
        },
      },
    });

    await expect(harness.service.publishRequest(IDS.request)).resolves.toMatchObject({
      status: 'succeeded',
      kind: 'snapshot_renewal',
      generation: '2',
    });
    expect(harness.put).not.toHaveBeenCalled();
    expect(harness.getHead().indexSha256).toBe(bootstrap.verifiedIndex.identity.sha256);
    const descriptor = await decodeRegistrySnapshotDescriptorCanonicalBytesV1(
      harness.getPointer().bytes,
    );
    expect(descriptor.wire).toMatchObject({
      generation: '2',
      indexSha256: bootstrap.verifiedIndex.identity.sha256,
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
        harness.publicObjects.set(harness.directoryPath, { bytes, metadata: publicMetadata(harness.directoryPath, bytes) });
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
  });

  it.each(['absent', 'corrupt', 'oversized'] as const)('rebuilds from ReleaseDocuments when the previous directory is %s', async (state) => {
    const harness = await createHarness({ openingCatalog: true });
    const stored = harness.publicObjects.get(harness.directoryPath)!;
    if (state === 'absent') harness.publicObjects.delete(harness.directoryPath);
    else {
      const bytes = state === 'corrupt'
        ? Uint8Array.from(stored.bytes, (byte, position) => position === 0 ? 0x20 : byte)
        : Uint8Array.from([...stored.bytes, 0x20]);
      harness.publicObjects.set(harness.directoryPath, { bytes, metadata: publicMetadata(harness.directoryPath, bytes) });
    }

    await expect(harness.service.publishRequest(IDS.request)).resolves.toMatchObject({ status: 'succeeded' });
    expect(catalogDocumentReads(harness)).toEqual(selectedCatalogDocuments(harness.catalog!));
    expect(await publishedDirectorySha256(harness)).toBe(harness.catalog!.directory.identity.sha256);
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
