import { createHash } from 'node:crypto';

import { describe, expect, it, vi } from 'vitest';
import { getDownloadUrl } from '@vercel/blob';

import {
  PUBLICATION_ARTIFACT_CONTENT_TYPE,
  PUBLICATION_ASSET_CONTENT_TYPE,
  REGISTRY_RELEASE_DOCUMENT_CONTENT_TYPE,
  blobCleanupObjectUrlV2,
  publicationObjectUrl,
  type BlobCleanupItemDataV3,
} from '@/modules/publication/domain';
import {
  buildRegistryReleaseDocumentBlobPathname,
  buildReleaseArtifactBlobPathname,
  buildReleaseImageBlobPathname,
  type WorkshopBlobMetadata,
  type WorkshopBlobPlatformPort,
} from '@/platform/blob';

import {
  createWorkshopPublicationCleanupService,
  type PublicationCleanupClaim,
  type WorkshopPublicationCleanupRuntimePersistence,
} from './cleanup-service';

type Transaction = Readonly<{ kind: 'cleanup-test' }>;
const transaction: Transaction = Object.freeze({ kind: 'cleanup-test' });

const ids = Object.freeze({
  batch: '01890d57-02d8-7cc1-98a1-123456789a01',
  item: '01890d57-02d8-7cc1-98a1-123456789a02',
  item2: '01890d57-02d8-7cc1-98a1-123456789a03',
  publication: '01890d57-02d8-7cc1-98a1-123456789a04',
  object: '01890d57-02d8-7cc1-98a1-123456789a05',
  packageRecord: '01890d57-02d8-7cc1-98a1-123456789a06',
  asset: 'asset_01890d57-02d8-7cc1-98a1-123456789a07',
});

const bytes = Buffer.from('durable-publication-cleanup', 'utf8');
const sha256 = createHash('sha256').update(bytes).digest('hex');
const pathname = buildReleaseImageBlobPathname({
  packageRecordId: ids.packageRecord,
  version: '1.0.0',
  sha256,
});
const publicOrigin = 'https://public.example';
const url = publicationObjectUrl(publicOrigin, pathname);
const downloadUrl = getDownloadUrl(url);
const destination = Object.freeze({
  store: 'public' as const,
  url,
  downloadUrl,
  etag: 'cleanup-etag',
  contentType: PUBLICATION_ASSET_CONTENT_TYPE,
});
const releaseDocumentBytes = Buffer.from('{"schemaVersion":1,"data":{}}', 'utf8');
const releaseDocumentSha256 = createHash('sha256')
  .update(releaseDocumentBytes)
  .digest('hex');
const releaseDocumentPathname = buildRegistryReleaseDocumentBlobPathname({
  packageRecordId: ids.packageRecord,
  version: '1.0.0',
});
const releaseDocumentUrl = blobCleanupObjectUrlV2(publicOrigin, releaseDocumentPathname);
const releaseDocumentDestination = Object.freeze({
  store: 'public' as const,
  url: releaseDocumentUrl,
  downloadUrl: getDownloadUrl(releaseDocumentUrl),
  etag: 'release-document-etag',
  contentType: REGISTRY_RELEASE_DOCUMENT_CONTENT_TYPE,
});
const artifactBytes = Buffer.from('private-artifact-cleanup', 'utf8');
const artifactSha256 = createHash('sha256').update(artifactBytes).digest('hex');
const artifactPathname = buildReleaseArtifactBlobPathname({
  packageRecordId: ids.packageRecord,
  version: '1.0.0',
});
const privateArtifactUrl =
  `https://private-workshop-store.example/${artifactPathname}`;
const privateArtifactDestination = Object.freeze({
  store: 'private' as const,
  url: privateArtifactUrl,
  etag: 'private-artifact-etag',
  contentType: PUBLICATION_ARTIFACT_CONTENT_TYPE,
});

function pendingItem(
  overrides: Partial<BlobCleanupItemDataV3> = {},
): BlobCleanupItemDataV3 {
  return {
    cleanupItemId: ids.item,
    cleanupBatchId: ids.batch,
    sourceReleasePublicationId: ids.publication,
    sourceObjectId: ids.object,
    ordinal: 0,
    buildPlanHash: 'a'.repeat(64),
    objectInventoryHash: 'b'.repeat(64),
    environment: 'preview',
    store: 'public',
    storeIdentity: 'workshop-preview-blob-public',
    publicOrigin,
    owner: {
      packageRecordId: ids.packageRecord,
      packageId: 'mod:pub_v1_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.example',
      version: '1.0.0',
    },
    pathname,
    object: {
      kind: 'asset',
      assetId: ids.asset,
      blobId: `sha256:${sha256}`,
      sha256,
      normalizerVersion: 'sharp-static-webp-v1',
      mimeType: 'image/webp',
      width: 1,
      height: 1,
      byteLength: bytes.byteLength,
    },
    destination: null,
    attemptCount: 0,
    status: 'pending',
    nextAttemptAt: null,
    deletedAt: null,
    failure: null,
    createdAt: '2026-07-19T01:00:00.000Z',
    updatedAt: '2026-07-19T01:00:00.000Z',
    ...overrides,
  } as BlobCleanupItemDataV3;
}

function deletingItem(item: BlobCleanupItemDataV3): BlobCleanupItemDataV3 {
  return {
    ...item,
    status: 'deleting',
    destination: item.destination ?? destination,
    attemptCount: item.attemptCount + 1,
    nextAttemptAt: null,
    deletedAt: null,
    failure: null,
    updatedAt: '2026-07-19T01:00:00.010Z',
  } as BlobCleanupItemDataV3;
}

function pendingReleaseDocumentItem(
  itemDestination: BlobCleanupItemDataV3['destination'] = releaseDocumentDestination,
): BlobCleanupItemDataV3 {
  return pendingItem({
    sourceObjectId: ids.item2,
    ordinal: 101,
    buildPlanHash: null,
    objectInventoryHash: null,
    pathname: releaseDocumentPathname,
    object: {
      kind: 'registry_release_document',
      sha256: releaseDocumentSha256,
      byteLength: releaseDocumentBytes.byteLength,
      mediaType: REGISTRY_RELEASE_DOCUMENT_CONTENT_TYPE,
    },
    destination: itemDestination,
  });
}

function pendingPrivateArtifactItem(
  itemDestination: BlobCleanupItemDataV3['destination'] =
    privateArtifactDestination,
): BlobCleanupItemDataV3 {
  return pendingItem({
    ordinal: 1,
    store: 'private',
    storeIdentity: 'workshop-preview-blob-private',
    pathname: artifactPathname,
    object: {
      kind: 'artifact',
      sha256: artifactSha256,
      byteLength: artifactBytes.byteLength,
    },
    destination: itemDestination,
  });
}

function persistence(
  claims: readonly PublicationCleanupClaim[],
) {
  const itemById = new Map(claims.flatMap((claim) => (
    claim.kind === 'cleanup' ? claim.items : []
  )).map((item) => [item.cleanupItemId, item]));
  const port: WorkshopPublicationCleanupRuntimePersistence<Transaction> = {
    claimWork: vi.fn(async () => claims),
    recordWorkflowRunsTerminal: vi.fn(async () => true),
    assertItemDeletable: vi.fn(async () => true),
    freezeItemDestination: vi.fn<
      WorkshopPublicationCleanupRuntimePersistence<Transaction>['freezeItemDestination']
    >(async (_transaction, input) => {
      const frozen = {
        ...(itemById.get(input.cleanupItemId) ?? pendingItem()),
        destination: input.destination,
        updatedAt: input.updatedAt,
      } as BlobCleanupItemDataV3;
      itemById.set(input.cleanupItemId, frozen);
      return frozen;
    }),
    beginItemDeletion: vi.fn<
      WorkshopPublicationCleanupRuntimePersistence<Transaction>['beginItemDeletion']
    >(async (_transaction, input) => {
      const deleting = deletingItem({
        ...(itemById.get(input.cleanupItemId) ?? pendingItem()),
        attemptCount: input.expectedAttemptCount,
        updatedAt: input.updatedAt,
      });
      itemById.set(input.cleanupItemId, deleting);
      return deleting;
    }),
    recordItemDeleted: vi.fn(async () => true),
    recordItemFailure: vi.fn(async () => true),
    completeBatch: vi.fn(async () => true),
    recordBatchFailure: vi.fn(async () => true),
  };
  return port;
}

function metadata(metadataUrl = url): WorkshopBlobMetadata<'public'> {
  return {
    pathname,
    url: metadataUrl,
    downloadUrl: getDownloadUrl(metadataUrl),
    contentType: PUBLICATION_ASSET_CONTENT_TYPE,
    contentDisposition: 'inline',
    cacheControl: 'public, max-age=31536000',
    etag: destination.etag,
    size: bytes.byteLength,
    uploadedAt: new Date('2026-07-19T01:00:00.000Z'),
  };
}

function blobPlatform(
  initiallyExists: boolean,
  metadataUrl = url,
  payload: Uint8Array = bytes,
  fixture: Readonly<{
    pathname: typeof pathname;
    contentType: string;
    etag: string;
  }> = {
    pathname,
    contentType: PUBLICATION_ASSET_CONTENT_TYPE,
    etag: destination.etag,
  },
) {
  let exists = initiallyExists;
  const fixtureMetadata = (): WorkshopBlobMetadata<'public'> => ({
    ...metadata(metadataUrl),
    pathname: fixture.pathname,
    url: metadataUrl,
    downloadUrl: getDownloadUrl(metadataUrl),
    contentType: fixture.contentType,
    etag: fixture.etag,
    size: payload.byteLength,
  });
  const head = vi.fn(async () => exists ? fixtureMetadata() : null);
  const get = vi.fn(async () => exists ? {
    stream: new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(payload);
        controller.close();
      },
    }),
    metadata: fixtureMetadata(),
  } : null);
  const deleteObject = vi.fn<
    WorkshopBlobPlatformPort['publicStore']['delete']
  >(async () => { exists = false; });
  return {
    head,
    get,
    deleteObject,
    platform: {
      environment: 'preview',
      publicStore: {
        access: 'public',
        head,
        get,
        delete: deleteObject,
        put: vi.fn(),
      },
    } as unknown as WorkshopBlobPlatformPort,
  };
}

function privateBlobPlatform() {
  let exists = true;
  const privateMetadata = (): WorkshopBlobMetadata<'private'> => ({
    pathname: artifactPathname,
    url: privateArtifactUrl,
    contentType: PUBLICATION_ARTIFACT_CONTENT_TYPE,
    contentDisposition: 'attachment',
    cacheControl: 'private, max-age=300',
    etag: privateArtifactDestination.etag,
    size: artifactBytes.byteLength,
    uploadedAt: new Date('2026-07-19T01:00:00.000Z'),
  });
  const head = vi.fn(async () => exists ? privateMetadata() : null);
  const get = vi.fn(async () => exists ? {
    stream: new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(artifactBytes);
        controller.close();
      },
    }),
    metadata: privateMetadata(),
  } : null);
  const deleteObject = vi.fn<
    WorkshopBlobPlatformPort['privateStore']['delete']
  >(async () => {
    exists = false;
  });
  const publicHead = vi.fn();
  const publicGet = vi.fn();
  const platform = {
    environment: 'preview',
    publicStore: {
      access: 'public',
      head: publicHead,
      get: publicGet,
      delete: vi.fn(),
      put: vi.fn(),
    },
    privateStore: {
      access: 'private',
      head,
      get,
      delete: deleteObject,
      put: vi.fn(),
      handleUpload: vi.fn(),
    },
  } as unknown as WorkshopBlobPlatformPort;
  return { deleteObject, get, head, platform, publicGet, publicHead };
}

function cleanupClaim(items: readonly BlobCleanupItemDataV3[]): PublicationCleanupClaim {
  return Object.freeze({
    kind: 'cleanup',
    cleanupBatchId: ids.batch,
    claimUpdatedAt: '2026-07-19T01:00:01.000Z',
    items,
  });
}

function service(
  port: WorkshopPublicationCleanupRuntimePersistence<Transaction>,
  blobs: WorkshopBlobPlatformPort,
  readStatus: (runId: string) => Promise<unknown> = async () => 'running',
) {
  return createWorkshopPublicationCleanupService({
    persistence: port,
    runTransaction: (operation) => operation(transaction),
    blobPlatform: blobs,
    workflow: { readStatus },
    now: () => new Date('2026-07-19T01:01:00.000Z'),
  });
}

describe('Workshop publication cleanup service', () => {
  it('records only completed, failed, or cancelled Workflow runs as terminal', async () => {
    const statuses = new Map([
      ['completed-run', 'completed'],
      ['failed-run', 'failed'],
      ['cancelled-run', 'cancelled'],
      ['pending-run', 'pending'],
      ['running-run', 'running'],
    ]);
    const claim: PublicationCleanupClaim = {
      kind: 'waiting',
      cleanupBatchId: ids.batch,
      claimUpdatedAt: '2026-07-19T01:00:01.000Z',
      workflowRuns: [...statuses.keys()].map((workflowRunId) => ({ workflowRunId })),
    };
    const port = persistence([claim]);
    const blobs = blobPlatform(false);

    await expect(service(
      port,
      blobs.platform,
      async (runId) => statuses.get(runId),
    ).runCleanupBatch(4)).resolves.toEqual({
      claimedCount: 1,
      completedCount: 1,
      failedCount: 0,
    });
    expect(port.recordWorkflowRunsTerminal).toHaveBeenCalledWith(
      transaction,
      expect.objectContaining({
        workflowRunIds: ['completed-run', 'failed-run', 'cancelled-run'],
      }),
    );
  });

  it('keeps Workflow runs active when getRun status lookup fails', async () => {
    const port = persistence([{
      kind: 'waiting',
      cleanupBatchId: ids.batch,
      claimUpdatedAt: '2026-07-19T01:00:01.000Z',
      workflowRuns: [{ workflowRunId: 'missing-run' }],
    }]);
    const blobs = blobPlatform(false);

    await expect(service(port, blobs.platform, async () => {
      throw new Error('provider unavailable');
    }).runCleanupBatch(4)).resolves.toMatchObject({ failedCount: 1 });
    expect(port.recordWorkflowRunsTerminal).not.toHaveBeenCalled();
  });

  it('records a planned object absent without freezing or issuing DELETE', async () => {
    const item = pendingItem();
    const port = persistence([cleanupClaim([item])]);
    const blobs = blobPlatform(false);

    await expect(service(port, blobs.platform).runCleanupBatch(4)).resolves.toEqual({
      claimedCount: 1,
      completedCount: 1,
      failedCount: 0,
    });
    expect(port.recordItemDeleted).toHaveBeenCalledWith(
      transaction,
      expect.objectContaining({ expectedAttemptCount: 0 }),
    );
    expect(port.freezeItemDestination).not.toHaveBeenCalled();
    expect(blobs.deleteObject).not.toHaveBeenCalled();
  });

  it('GET-verifies and freezes a lost planned destination before deleting it', async () => {
    const item = pendingItem();
    const port = persistence([cleanupClaim([item])]);
    const blobs = blobPlatform(true);

    await expect(service(port, blobs.platform).runCleanupBatch(4)).resolves.toMatchObject({
      completedCount: 1,
    });
    expect(blobs.get).toHaveBeenCalled();
    expect(port.freezeItemDestination).toHaveBeenCalledWith(
      transaction,
      expect.objectContaining({ destination }),
    );
    expect(port.beginItemDeletion).toHaveBeenCalled();
    expect(blobs.deleteObject).toHaveBeenCalledWith(
      pathname,
      expect.objectContaining({ ifMatch: destination.etag }),
    );
  });

  it('begins a durable attempt for a known destination before probing it', async () => {
    const item = pendingItem({ destination });
    const port = persistence([cleanupClaim([item])]);
    const blobs = blobPlatform(true);

    await expect(service(port, blobs.platform).runCleanupBatch(4)).resolves.toMatchObject({
      completedCount: 1,
    });
    expect(port.beginItemDeletion).toHaveBeenCalledWith(
      transaction,
      expect.objectContaining({ expectedAttemptCount: 0 }),
    );
  });

  it('deletes a handed-off Registry ReleaseDocument with its JSON identity', async () => {
    const item = pendingReleaseDocumentItem();
    const port = persistence([cleanupClaim([item])]);
    const blobs = blobPlatform(
      true,
      releaseDocumentUrl,
      releaseDocumentBytes,
      {
        pathname: releaseDocumentPathname,
        contentType: REGISTRY_RELEASE_DOCUMENT_CONTENT_TYPE,
        etag: releaseDocumentDestination.etag,
      },
    );

    await expect(service(port, blobs.platform).runCleanupBatch(4)).resolves.toMatchObject({
      completedCount: 1,
      failedCount: 0,
    });
    expect(blobs.deleteObject).toHaveBeenCalledWith(
      releaseDocumentPathname,
      expect.objectContaining({ ifMatch: releaseDocumentDestination.etag }),
    );
  });

  it('GET-verifies and conditionally deletes a private artifact from the private Store', async () => {
    const item = pendingPrivateArtifactItem();
    const port = persistence([cleanupClaim([item])]);
    const blobs = privateBlobPlatform();

    await expect(service(port, blobs.platform).runCleanupBatch(4)).resolves.toMatchObject({
      completedCount: 1,
      failedCount: 0,
    });
    expect(blobs.get).toHaveBeenCalledOnce();
    expect(blobs.deleteObject).toHaveBeenCalledWith(
      artifactPathname,
      expect.objectContaining({ ifMatch: privateArtifactDestination.etag }),
    );
    expect(blobs.publicHead).not.toHaveBeenCalled();
    expect(blobs.publicGet).not.toHaveBeenCalled();
  });

  it('recovers and deletes a Registry ReleaseDocument written before its ledger update', async () => {
    const item = pendingReleaseDocumentItem(null);
    const port = persistence([cleanupClaim([item])]);
    const blobs = blobPlatform(
      true,
      releaseDocumentUrl,
      releaseDocumentBytes,
      {
        pathname: releaseDocumentPathname,
        contentType: REGISTRY_RELEASE_DOCUMENT_CONTENT_TYPE,
        etag: releaseDocumentDestination.etag,
      },
    );

    await expect(service(port, blobs.platform).runCleanupBatch(4)).resolves.toMatchObject({
      completedCount: 1,
      failedCount: 0,
    });
    expect(port.freezeItemDestination).toHaveBeenCalledWith(
      transaction,
      expect.objectContaining({ destination: releaseDocumentDestination }),
    );
    expect(blobs.get).toHaveBeenCalled();
    expect(blobs.deleteObject).toHaveBeenCalledWith(
      releaseDocumentPathname,
      expect.objectContaining({ ifMatch: releaseDocumentDestination.etag }),
    );
  });

  it('never freezes or deletes a same-path object from the wrong public origin', async () => {
    const item = pendingItem();
    const port = persistence([cleanupClaim([item])]);
    const blobs = blobPlatform(true, `https://wrong.example/${pathname}`);

    await expect(service(port, blobs.platform).runCleanupBatch(4)).resolves.toMatchObject({
      failedCount: 1,
    });
    expect(port.freezeItemDestination).not.toHaveBeenCalled();
    expect(blobs.get).not.toHaveBeenCalled();
    expect(blobs.deleteObject).not.toHaveBeenCalled();
    expect(port.recordBatchFailure).toHaveBeenCalledWith(
      transaction,
      expect.objectContaining({
        failure: expect.objectContaining({ retryable: false }),
      }),
    );
  });

  it('GET-verifies content hash before freezing a recovered destination', async () => {
    const item = pendingItem();
    const port = persistence([cleanupClaim([item])]);
    const mismatched = Buffer.alloc(bytes.byteLength, 0x78);
    const blobs = blobPlatform(true, url, mismatched);

    await expect(service(port, blobs.platform).runCleanupBatch(4)).resolves.toMatchObject({
      failedCount: 1,
    });
    expect(blobs.get).toHaveBeenCalled();
    expect(port.freezeItemDestination).not.toHaveBeenCalled();
    expect(blobs.deleteObject).not.toHaveBeenCalled();
  });
});
