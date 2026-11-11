import { createHash } from 'node:crypto';

import { afterEach, describe, expect, it, vi } from 'vitest';
import { getDownloadUrl } from '@vercel/blob';
import { installWorkshopFailureReporter } from '@daoyuan/workshop-observability/server/reporter';

import { DYMOD_ARTIFACT_STORAGE_CONTENT_TYPE } from '@daoyuan/domain/dymod/media-types';
import {
  PUBLICATION_ASSET_CONTENT_TYPE,
  REGISTRY_RELEASE_DOCUMENT_CONTENT_TYPE,
  blobCleanupObjectUrlV1,
  publicationObjectUrl,
  type BlobCleanupItemDataV1,
} from '@daoyuan/publication/domain';
import {
  buildRegistryReleaseDocumentBlobPathname,
  buildReleaseArtifactBlobPathname,
  buildReleaseImageBlobPathname,
  type WorkshopBlobMetadata,
  type WorkshopBlobPlatformPort,
} from '@daoyuan/blob/workshop';

import {
  createWorkshopPublicationCleanupService,
  WORKSHOP_PUBLICATION_CLEANUP_EXECUTION_POLICY,
  type PublicationCleanupClaim,
  type WorkshopPublicationCleanupRuntimePersistence,
} from './cleanup-service';
import { PublicationObjectStorageError } from './object-storage';

afterEach(() => installWorkshopFailureReporter(() => undefined));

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
const releaseDocumentUrl = blobCleanupObjectUrlV1(publicOrigin, releaseDocumentPathname);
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
  contentType: DYMOD_ARTIFACT_STORAGE_CONTENT_TYPE,
});

function pendingItem(
  overrides: Partial<BlobCleanupItemDataV1> = {},
): BlobCleanupItemDataV1 {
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
      normalizerVersion: 'static-lossless-webp-v3',
      mimeType: 'image/webp',
      width: 1,
      height: 1,
      byteLength: bytes.byteLength,
      blurDataURL: 'data:image/webp;base64,AAAA',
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
  } as BlobCleanupItemDataV1;
}

function deletingItem(item: BlobCleanupItemDataV1): BlobCleanupItemDataV1 {
  return {
    ...item,
    status: 'deleting',
    destination: item.destination ?? destination,
    attemptCount: item.attemptCount + 1,
    nextAttemptAt: null,
    deletedAt: null,
    failure: null,
    updatedAt: '2026-07-19T01:00:00.010Z',
  } as BlobCleanupItemDataV1;
}

function pendingReleaseDocumentItem(
  itemDestination: BlobCleanupItemDataV1['destination'] = releaseDocumentDestination,
): BlobCleanupItemDataV1 {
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
  itemDestination: BlobCleanupItemDataV1['destination'] =
    privateArtifactDestination,
): BlobCleanupItemDataV1 {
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
    claimBatch: vi.fn(async () => claims[0] ?? Object.freeze({ kind: 'completed' as const })),
    renewBatchClaim: vi.fn(async (_transaction, input) => input.renewedAt),
    recordWorkflowRunsTerminal: vi.fn(async () => true),
    assertItemDeletable: vi.fn(async () => 'deletable' as const),
    freezeItemDestination: vi.fn<
      WorkshopPublicationCleanupRuntimePersistence<Transaction>['freezeItemDestination']
    >(async (_transaction, input) => {
      const frozen = {
        ...(itemById.get(input.cleanupItemId) ?? pendingItem()),
        destination: input.destination,
        updatedAt: input.updatedAt,
      } as BlobCleanupItemDataV1;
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
    completeBatch: vi.fn(async () => 'completed' as const),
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
  >(async (target) => {
    // Derived objects of an image are deleted beside it; only the image itself is modelled.
    if (!target.endsWith('.jpg')) exists = false;
  });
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
    contentType: DYMOD_ARTIFACT_STORAGE_CONTENT_TYPE,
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
    },
  } as unknown as WorkshopBlobPlatformPort;
  return { deleteObject, get, head, platform, publicGet, publicHead };
}

function cleanupClaim(items: readonly BlobCleanupItemDataV1[]): PublicationCleanupClaim {
  return Object.freeze({
    kind: 'cleanup',
    cleanupBatchId: ids.batch,
    claimUpdatedAt: '2026-07-19T01:00:01.000Z',
    items,
    hasMoreItems: false,
    nextAttemptAt: null,
  });
}

function service(
  port: WorkshopPublicationCleanupRuntimePersistence<Transaction>,
  blobs: WorkshopBlobPlatformPort,
  readStatus: (runId: string) => Promise<unknown> = async () => 'running',
  currentTime: () => Date = () => new Date('2026-07-19T01:01:00.000Z'),
) {
  const cleanupService = createWorkshopPublicationCleanupService({
    persistence: port,
    runTransaction: (operation) => operation(transaction),
    blobPlatform: blobs,
    workflow: { readStatus },
    now: currentTime,
  });
  return Object.freeze({
    runCleanup(
      budget = {
        deadlineAt: Date.parse('2026-07-19T01:05:30.000Z'),
      },
    ) {
      return cleanupService.runCleanupById(ids.batch, budget);
    },
  });
}

describe('Workshop publication cleanup service', () => {
  it('keeps the maximum Blob work inside one delivery window', () => {
    expect(WORKSHOP_PUBLICATION_CLEANUP_EXECUTION_POLICY).toMatchObject({
      itemConcurrency: 2,
      itemTimeoutMs: 45_000,
      itemsPerBatchClaim: 4,
      settleReserveMs: 15_000,
      maxBlobTimeMs: 90_000,
    });
  });

  it('does not claim work without one complete item-wave and settlement reserve', async () => {
    const port = persistence([]);
    const blobs = blobPlatform(false);

    await expect(service(port, blobs.platform).runCleanup({
      deadlineAt: Date.parse('2026-07-19T01:02:44.999Z'),
    })).rejects.toThrow('bounded execution deadline');
    expect(port.claimBatch).not.toHaveBeenCalled();
  });

  it.each([
    [{ kind: 'completed' as const }, { status: 'completed' as const }],
    [{ kind: 'terminal' as const }, { status: 'terminal' as const }],
    [
      { kind: 'not_due' as const, nextAttemptAt: '2026-07-19T02:00:00.000Z' },
      { status: 'not_due' as const, nextAttemptAt: '2026-07-19T02:00:00.000Z' },
    ],
    [
      { kind: 'lease_held' as const, retryAt: '2026-07-19T01:06:00.000Z' },
      { status: 'lease_held' as const, retryAt: '2026-07-19T01:06:00.000Z' },
    ],
  ])('returns the targeted authority result without touching Blob storage', async (claim, result) => {
    const port = persistence([claim]);
    const blobs = blobPlatform(false);

    await expect(service(port, blobs.platform).runCleanup()).resolves.toEqual(result);
    expect(port.claimBatch).toHaveBeenCalledWith(
      transaction,
      expect.objectContaining({ cleanupBatchId: ids.batch }),
    );
    expect(port.assertItemDeletable).not.toHaveBeenCalled();
  });

  it('bounds each durable claim and renews its timestamp fence before Blob work', async () => {
    const item = pendingItem();
    const port = persistence([cleanupClaim([item])]);
    const blobs = blobPlatform(false);

    await expect(service(port, blobs.platform).runCleanup()).resolves.toEqual({
      status: 'completed',
    });
    expect(port.claimBatch).toHaveBeenCalledWith(
      transaction,
      expect.objectContaining({
        cleanupBatchId: ids.batch,
        maxItemsPerBatch: 4,
        maxWorkflowRunsPerBatch: 4,
      }),
    );
    expect(port.renewBatchClaim).toHaveBeenCalledOnce();
    expect(port.assertItemDeletable).toHaveBeenCalledWith(
      transaction,
      expect.objectContaining({
        claimUpdatedAt: '2026-07-19T01:01:00.000Z',
      }),
    );
  });

  it('stops before Blob access when another worker takes over the claim fence', async () => {
    const port = persistence([cleanupClaim([pendingItem({ destination })])]);
    port.renewBatchClaim = vi.fn(async () => null);
    const blobs = blobPlatform(true);

    await expect(service(port, blobs.platform).runCleanup()).rejects.toThrow(
      'no longer owns its claim',
    );
    expect(port.assertItemDeletable).not.toHaveBeenCalled();
    expect(blobs.head).not.toHaveBeenCalled();
    expect(port.recordBatchFailure).not.toHaveBeenCalled();
  });

  it('aborts stalled Blob work at the per-item deadline and durably releases the batch', async () => {
    const report = vi.fn();
    installWorkshopFailureReporter(report);
    vi.useFakeTimers();
    try {
      const item = pendingItem({ destination });
      const port = persistence([cleanupClaim([item])]);
      const blobs = blobPlatform(true);
      const stalledHead = vi.fn<
        WorkshopBlobPlatformPort['publicStore']['head']
      >(async (_pathname, options) => new Promise((_, reject) => {
        const signal = options?.signal;
        if (!signal) {
          reject(new Error('Missing cleanup AbortSignal'));
          return;
        }
        const abort = () => reject(signal.reason);
        if (signal.aborted) abort();
        else signal.addEventListener('abort', abort, { once: true });
      }));
      const stalledPlatform = {
        ...blobs.platform,
        publicStore: {
          ...blobs.platform.publicStore,
          head: stalledHead,
        },
      } as WorkshopBlobPlatformPort;

      const cleanup = service(port, stalledPlatform).runCleanup();
      await vi.advanceTimersByTimeAsync(
        WORKSHOP_PUBLICATION_CLEANUP_EXECUTION_POLICY.itemTimeoutMs,
      );

      await expect(cleanup).resolves.toMatchObject({
        status: 'retryable',
        nextAttemptAt: '2026-07-19T01:02:00.000Z',
      });
      expect(port.recordItemFailure).toHaveBeenCalledOnce();
      expect(port.recordBatchFailure).toHaveBeenCalledOnce();
      expect(report).toHaveBeenCalledOnce();
      expect(report).toHaveBeenCalledWith(expect.any(Error), expect.objectContaining({
        level: 'warning',
        workItemId: ids.batch,
        attempt: 1,
        retryable: true,
        errorProjection: expect.objectContaining({ counters: {
          claimedItems: 1, attemptedItems: 1, completedItems: 0, failedItems: 1, concurrency: 2,
        } }),
      }), undefined);
    } finally {
      vi.useRealTimers();
    }
  });

  it('throws when retryable item failure settlement loses its fence', async () => {
    const item = pendingItem({ destination });
    const port = persistence([cleanupClaim([item])]);
    port.recordItemFailure = vi.fn(async () => false);
    const blobs = blobPlatform(true);
    blobs.deleteObject.mockRejectedValueOnce(new Error('R2 unavailable'));

    await expect(service(port, blobs.platform).runCleanup()).rejects.toThrow(
      'no longer owns its claim',
    );
    expect(port.recordBatchFailure).not.toHaveBeenCalled();
  });

  it('releases a partial item slice as retryable instead of leaving it running', async () => {
    const claim = {
      ...cleanupClaim([pendingItem()]),
      hasMoreItems: true,
    } as Extract<PublicationCleanupClaim, { kind: 'cleanup' }>;
    const port = persistence([claim]);
    const blobs = blobPlatform(false);

    await expect(service(port, blobs.platform).runCleanup()).resolves.toEqual({
      status: 'continue',
    });
    expect(port.completeBatch).not.toHaveBeenCalled();
    expect(port.recordBatchFailure).toHaveBeenCalledWith(
      transaction,
      expect.objectContaining({
        failure: expect.objectContaining({
          code: 'PUBLICATION_CLEANUP_INCOMPLETE',
          retryable: true,
        }),
      }),
    );
  });

  it('recovers a delete whose ledger acknowledgement was lost before retry', async () => {
    const report = vi.fn();
    installWorkshopFailureReporter(report);
    const initial = pendingItem({ destination });
    const firstPort = persistence([cleanupClaim([initial])]);
    firstPort.recordItemDeleted = vi.fn(async () => {
      throw new Error('database connection dropped after Blob delete');
    });
    const blobs = blobPlatform(true);

    await expect(service(firstPort, blobs.platform).runCleanup()).rejects.toThrow(
      'settlement is uncertain',
    );
    const imageDeletions = () => blobs.deleteObject.mock.calls.filter(([target]) => target === pathname);
    expect(imageDeletions()).toHaveLength(1);

    const retryItem = deletingItem(initial);
    const retryPort = persistence([cleanupClaim([retryItem])]);
    await expect(service(retryPort, blobs.platform).runCleanup()).resolves
      .toEqual({ status: 'completed' });
    expect(retryPort.recordItemDeleted).toHaveBeenCalledOnce();
    expect(imageDeletions()).toHaveLength(1);
    expect(report).not.toHaveBeenCalled();
  });

  it.each([0, 1])('reports one representative failure when cleanup wave %s contains multiple errors', async (failedWave) => {
    const report = vi.fn();
    installWorkshopFailureReporter(report);
    const items = [ids.item, ids.item2,
      '01890d57-02d8-7cc1-98a1-123456789a08',
      '01890d57-02d8-7cc1-98a1-123456789a09',
    ].map((cleanupItemId, ordinal) => pendingItem({ cleanupItemId, ordinal, destination }));
    const port = persistence([cleanupClaim(items)]);
    const blobs = blobPlatform(false);
    for (let index = 0; index < failedWave * 2; index += 1) {
      blobs.head.mockResolvedValueOnce(null);
    }
    const transient = new Error('R2 unavailable');
    const terminal = new PublicationObjectStorageError('OBJECT_IDENTITY_CONFLICT');
    blobs.head.mockRejectedValueOnce(transient).mockRejectedValueOnce(terminal);

    await expect(service(port, blobs.platform).runCleanup()).resolves.toEqual({ status: 'terminal' });
    expect(report).toHaveBeenCalledOnce();
    expect(report).toHaveBeenCalledWith(terminal, expect.objectContaining({
      level: 'error',
      workItemId: ids.batch,
      attempt: 1,
      retryable: false,
      errorProjection: expect.objectContaining({ counters: {
        claimedItems: 4,
        attemptedItems: (failedWave + 1) * 2,
        completedItems: failedWave * 2,
        failedItems: 2,
        concurrency: 2,
      } }),
    }), undefined);
    expect(blobs.head).toHaveBeenCalledTimes((failedWave + 1) * 2);
    expect(port.recordItemDeleted).toHaveBeenCalledTimes(failedWave * 2);
    expect(port.completeBatch).not.toHaveBeenCalled();
  });

  it('records only completed, failed, or cancelled Workflow runs as terminal', async () => {
    const statuses = new Map([
      ['completed-run', 'completed'],
      ['failed-run', 'failed'],
      ['cancelled-run', 'cancelled'],
      ['running-run', 'running'],
    ]);
    const claim: PublicationCleanupClaim = {
      kind: 'waiting',
      cleanupBatchId: ids.batch,
      claimUpdatedAt: '2026-07-19T01:00:01.000Z',
      workflowRuns: [...statuses.keys()].map((workflowRunId) => ({ workflowRunId })),
      hasMoreRuns: false,
    };
    const port = persistence([claim]);
    const blobs = blobPlatform(false);

    await expect(service(
      port,
      blobs.platform,
      async (runId) => statuses.get(runId),
    ).runCleanup()).resolves.toEqual({
      status: 'workflow_wait',
    });
    expect(port.recordWorkflowRunsTerminal).toHaveBeenCalledWith(
      transaction,
      expect.objectContaining({
        workflowRunIds: ['completed-run', 'failed-run', 'cancelled-run'],
      }),
    );
  });

  it('continues immediately after a terminal Workflow page', async () => {
    const port = persistence([{
      kind: 'waiting',
      cleanupBatchId: ids.batch,
      claimUpdatedAt: '2026-07-19T01:00:01.000Z',
      workflowRuns: [{ workflowRunId: 'completed-run' }],
      hasMoreRuns: true,
    }]);
    const blobs = blobPlatform(false);

    await expect(service(
      port,
      blobs.platform,
      async () => 'completed',
    ).runCleanup()).resolves.toEqual({ status: 'continue' });
  });

  it('keeps Workflow runs active when getRun status lookup fails', async () => {
    const port = persistence([{
      kind: 'waiting',
      cleanupBatchId: ids.batch,
      claimUpdatedAt: '2026-07-19T01:00:01.000Z',
      workflowRuns: [{ workflowRunId: 'missing-run' }],
      hasMoreRuns: false,
    }]);
    const blobs = blobPlatform(false);

    await expect(service(port, blobs.platform, async () => {
      throw new Error('provider unavailable');
    }).runCleanup()).rejects.toThrow('provider unavailable');
    expect(port.recordWorkflowRunsTerminal).not.toHaveBeenCalled();
  });

  it('records a planned object absent without freezing or issuing DELETE', async () => {
    const item = pendingItem();
    const port = persistence([cleanupClaim([item])]);
    const blobs = blobPlatform(false);

    await expect(service(port, blobs.platform).runCleanup()).resolves.toEqual({
      status: 'completed',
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

    await expect(service(port, blobs.platform).runCleanup()).resolves.toEqual({
      status: 'completed',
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

  it('deletes the derived objects of a published image before the image', async () => {
    const port = persistence([cleanupClaim([pendingItem({ destination })])]);
    const blobs = blobPlatform(true);

    await service(port, blobs.platform).runCleanup();

    expect(blobs.deleteObject.mock.calls.map(([target]) => target)).toEqual([
      pathname.replace(/\.webp$/u, '.og-512w-q88.jpg'),
      pathname,
    ]);
  });

  it('begins a durable attempt for a known destination before probing it', async () => {
    const item = pendingItem({ destination });
    const port = persistence([cleanupClaim([item])]);
    const blobs = blobPlatform(true);

    await expect(service(port, blobs.platform).runCleanup()).resolves.toEqual({
      status: 'completed',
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

    await expect(service(port, blobs.platform).runCleanup()).resolves.toEqual({
      status: 'completed',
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

    await expect(service(port, blobs.platform).runCleanup()).resolves.toEqual({
      status: 'completed',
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

    await expect(service(port, blobs.platform).runCleanup()).resolves.toEqual({
      status: 'completed',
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

    await expect(service(port, blobs.platform).runCleanup()).resolves.toEqual({
      status: 'terminal',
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

    await expect(service(port, blobs.platform).runCleanup()).resolves.toEqual({
      status: 'terminal',
    });
    expect(blobs.get).toHaveBeenCalled();
    expect(port.freezeItemDestination).not.toHaveBeenCalled();
    expect(blobs.deleteObject).not.toHaveBeenCalled();
  });
});
