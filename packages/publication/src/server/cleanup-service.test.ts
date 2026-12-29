import {
  buildWorkshopDymodReleaseAssetPathnameV1,
  buildWorkshopDymodReleaseAssetPathnameV2,
} from '@daoyuan/content/workshop-identity/release-object-pathname';
import { createHash } from 'node:crypto';

import { afterEach, describe, expect, it, vi } from 'vitest';
import { getDownloadUrl } from '@vercel/blob';
import { installWorkshopFailureReporter } from '@daoyuan/workshop-observability/server/reporter';
import { makeTestRunner } from '@daoyuan/effect-kit/testing';
import { readRuntimeFailureFacts } from '@daoyuan/monitoring/failure-phase';
import { readWorkshopFailurePhase } from '@daoyuan/workshop-observability/server/failure-phase';
import type { EffectRunner } from '@daoyuan/effect-kit/run';

import { WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE } from '@daoyuan/domain/normalized-image';
import { DYMOD_ARTIFACT_STORAGE_CONTENT_TYPE } from '@daoyuan/domain/dymod/media-types';
import {
  blobCleanupObjectUrlV1,
  type BlobCleanupItemDataV1,
} from '@daoyuan/publication/domain';
import {
  REGISTRY_RELEASE_DOCUMENT_CONTENT_TYPE,
  publicationObjectUrl,
} from '@daoyuan/publication/domain/shared';
import {
  buildRegistryReleaseDocumentBlobPathname,
  buildReleaseArtifactBlobPathname,
  type WorkshopBlobMetadata,
  type WorkshopBlobPlatformPort,
} from '@daoyuan/blob/workshop';

import {
  createWorkshopPublicationCleanupService,
  type PublicationCleanupWork,
  type WorkshopPublicationCleanupRuntimePersistence,
} from './cleanup-service';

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
const pathname = buildWorkshopDymodReleaseAssetPathnameV1({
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
  contentType: WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE,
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
  `https://account.r2.cloudflarestorage.com/workshop-private/${artifactPathname}`;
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
    status: 'pending',
    deletedAt: null,
    createdAt: '2026-07-19T01:00:00.000Z',
    updatedAt: '2026-07-19T01:00:00.000Z',
    ...overrides,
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
  claims: readonly PublicationCleanupWork[],
) {
  const port: WorkshopPublicationCleanupRuntimePersistence<Transaction> = {
    readBatch: vi.fn(async () => claims[0] ?? Object.freeze({ kind: 'completed' as const })),
    forgetTerminalWorkflowRuns: vi.fn(async () => undefined),
    freezeItemDestination: vi.fn<
      WorkshopPublicationCleanupRuntimePersistence<Transaction>['freezeItemDestination']
    >(async (_transaction, input) => input.destination),
    recordItemDeleted: vi.fn(async () => undefined),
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
    contentType: WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE,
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
    contentType: WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE,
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
  const head = vi.fn(async (
    _pathname?: string,
    _options?: Readonly<{ signal?: AbortSignal }>,
  ): Promise<WorkshopBlobMetadata<'public'> | null> => exists ? fixtureMetadata() : null);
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

/** A public store holding the handed-off Registry ReleaseDocument. */
function releaseDocumentBlobPlatform() {
  return blobPlatform(true, releaseDocumentUrl, releaseDocumentBytes, {
    pathname: releaseDocumentPathname,
    contentType: REGISTRY_RELEASE_DOCUMENT_CONTENT_TYPE,
    etag: releaseDocumentDestination.etag,
  });
}

function privateBlobPlatform(metadataUrl = privateArtifactUrl) {
  let exists = true;
  const privateMetadata = (): WorkshopBlobMetadata<'private'> => ({
    pathname: artifactPathname,
    url: metadataUrl,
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

function cleanupClaim(
  items: readonly BlobCleanupItemDataV1[],
): Extract<PublicationCleanupWork, { kind: 'cleanup' }> {
  return Object.freeze({
    kind: 'cleanup',
    items,
    hasMoreItems: false,
  });
}

function service(
  port: WorkshopPublicationCleanupRuntimePersistence<Transaction>,
  blobs: WorkshopBlobPlatformPort,
  isTerminal: (runId: string) => Promise<boolean> = async () => false,
  currentTime: () => Date = () => new Date('2026-07-19T01:01:00.000Z'),
  runner?: EffectRunner,
) {
  const cleanupService = createWorkshopPublicationCleanupService({
    persistence: port,
    runTransaction: (operation) => operation(transaction),
    blobPlatform: blobs,
    workflow: { isTerminal },
    now: currentTime,
    ...(runner === undefined ? {} : { runner }),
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
  it('does not read work without a complete delivery budget and settlement reserve', async () => {
    const port = persistence([]);
    await expect(service(port, blobPlatform(false).platform).runCleanup({
      deadlineAt: Date.parse('2026-07-19T01:02:00.000Z'),
    })).rejects.toMatchObject({ name: 'PublicationCleanupDeadlineError' });
    expect(port.readBatch).not.toHaveBeenCalled();
  });

  it('continues an unfinished page without settling the batch as a failure', async () => {
    const port = persistence([{ ...cleanupClaim([pendingItem()]), hasMoreItems: true }]);
    await expect(service(port, blobPlatform(false).platform).runCleanup())
      .resolves.toEqual({ status: 'continue' });
    expect(port.recordBatchFailure).not.toHaveBeenCalled();
    expect(port.completeBatch).not.toHaveBeenCalled();
  });

  it('retries after a deleted object could not be recorded', async () => {
    const port = persistence([cleanupClaim([pendingItem({ destination })])]);
    const blobs = blobPlatform(true);
    vi.mocked(port.recordItemDeleted).mockRejectedValueOnce(new Error('database unavailable'));

    await expect(service(port, blobs.platform).runCleanup()).rejects.toMatchObject({ name: 'PublicationCleanupSettlementError' });
    expect(port.recordBatchFailure).not.toHaveBeenCalled();
    expect(blobs.deleteObject).toHaveBeenCalledWith(pathname, expect.anything());
    await expect(service(port, blobs.platform).runCleanup()).resolves.toEqual({ status: 'completed' });
    expect(blobs.deleteObject.mock.calls.filter(([target]) => target === pathname)).toHaveLength(1);
  });

  it('forgets only the Workflow runs that ended', async () => {
    const terminal = new Map([
      ['completed-run', true],
      ['failed-run', true],
      ['running-run', false],
    ]);
    const claim: PublicationCleanupWork = {
      kind: 'waiting',
      workflowRunIds: [...terminal.keys()],
    };
    const port = persistence([claim]);
    const blobs = blobPlatform(false);

    await expect(service(
      port,
      blobs.platform,
      async (runId) => terminal.get(runId)!,
    ).runCleanup()).resolves.toEqual({
      status: 'workflow_wait',
    });
    expect(port.forgetTerminalWorkflowRuns).toHaveBeenCalledWith(
      transaction,
      expect.objectContaining({
        workflowRunIds: ['completed-run', 'failed-run'],
      }),
    );
  });

  it.each([
    ['continues immediately after a terminal Workflow page', true, 'continue', ['solo-run']],
    ['keeps waiting while a Workflow run has not ended', false, 'workflow_wait', null],
  ] as const)('%s', async (_name, terminal, status, forgotten) => {
    const port = persistence([{ kind: 'waiting', workflowRunIds: ['solo-run'] }]);

    await expect(service(port, blobPlatform(false).platform, async () => terminal).runCleanup())
      .resolves.toEqual({ status });
    if (forgotten === null) expect(port.forgetTerminalWorkflowRuns).not.toHaveBeenCalled();
    else {
      expect(port.forgetTerminalWorkflowRuns).toHaveBeenCalledWith(
        transaction,
        expect.objectContaining({ workflowRunIds: forgotten }),
      );
    }
  });

  it('stops waiting for Workflow statuses at the poll deadline', async () => {
    const test = makeTestRunner();
    try {
      const port = persistence([{ kind: 'waiting', workflowRunIds: ['stalled-run'] }]);
      const outcome = service(
        port,
        blobPlatform(false).platform,
        () => new Promise<never>(() => undefined),
        undefined,
        test.runner,
      ).runCleanup().catch((error: unknown) => error);

      await test.advance(await test.nextWakeUp());

      const failure = await outcome;
      expect(failure).toMatchObject({ name: 'PublicationCleanupDeadlineError' });
      // As with the platform deadline, the cause is a TimeoutError.
      expect(readRuntimeFailureFacts((failure as Error).cause).errorType).toBe('TimeoutError');
      expect(port.forgetTerminalWorkflowRuns).not.toHaveBeenCalled();
    } finally {
      await test.dispose();
    }
  });

  it('settles an item whose storage outlasts its deadline as a retryable failure', async () => {
    const test = makeTestRunner();
    try {
      const port = persistence([cleanupClaim([pendingItem()])]);
      const blobs = blobPlatform(true);
      blobs.head.mockImplementation((_pathname, options) => (
        new Promise((_resolve, reject) => {
          options?.signal?.addEventListener('abort', () => reject(options.signal?.reason), { once: true });
        })
      ));
      const reported: unknown[] = [];
      installWorkshopFailureReporter((error) => { reported.push(error); });
      const outcome = service(port, blobs.platform, undefined, undefined, test.runner).runCleanup();

      await test.advance(await test.nextWakeUp());

      await expect(outcome).resolves.toEqual({ status: 'retryable', retryAfterMs: undefined });
      // The record classifies the item deadline as the platform's timeout was.
      expect(readRuntimeFailureFacts(reported[0]).errorType).toBe('TimeoutError');
      expect(readWorkshopFailurePhase(reported[0]).classification).toBe('network_timeout');
      expect(port.recordBatchFailure).toHaveBeenCalledWith(transaction, expect.objectContaining({
        cleanupItemId: ids.item,
        failure: expect.objectContaining({ retryable: true }),
      }));
      expect(port.freezeItemDestination).not.toHaveBeenCalled();
    } finally {
      await test.dispose();
    }
  });

  it('keeps Workflow runs active when getRun status lookup fails', async () => {
    const port = persistence([{
      kind: 'waiting',
      workflowRunIds: ['missing-run'],
    }]);
    const blobs = blobPlatform(false);

    const providerError = new Error('provider unavailable');
    await expect(service(port, blobs.platform, async () => {
      throw providerError;
    }).runCleanup()).rejects.toBe(providerError);
    expect(port.forgetTerminalWorkflowRuns).not.toHaveBeenCalled();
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
      expect.objectContaining({ cleanupItemId: item.cleanupItemId }),
    );
    expect(port.freezeItemDestination).not.toHaveBeenCalled();
    expect(blobs.deleteObject).not.toHaveBeenCalled();
  });

  it('waits for the recovered destination to commit before deleting it', async () => {
    const item = pendingItem();
    const port = persistence([cleanupClaim([item])]);
    const blobs = blobPlatform(true);
    vi.mocked(port.freezeItemDestination).mockRejectedValueOnce(new Error('database unavailable'));
    const cleanup = service(port, blobs.platform);

    await expect(cleanup.runCleanup()).rejects.toMatchObject({ name: 'PublicationCleanupSettlementError' });
    expect(blobs.deleteObject).not.toHaveBeenCalled();

    await expect(cleanup.runCleanup()).resolves.toEqual({
      status: 'completed',
    });
    expect(port.freezeItemDestination).toHaveBeenCalledWith(
      transaction,
      expect.objectContaining({ destination }),
    );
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

  it('deletes a handed-off Registry ReleaseDocument with its JSON identity', async () => {
    const item = pendingReleaseDocumentItem();
    const port = persistence([cleanupClaim([item])]);
    const blobs = releaseDocumentBlobPlatform();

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

  it('recovers a private artifact written before its ledger update from its bucket URL', async () => {
    const item = pendingPrivateArtifactItem(null);
    const db = persistence([cleanupClaim([item])]);
    const blobs = privateBlobPlatform();

    await expect(service(db, blobs.platform).runCleanup()).resolves.toEqual({ status: 'completed' });

    expect(db.freezeItemDestination).toHaveBeenCalledWith(transaction, expect.objectContaining({
      destination: privateArtifactDestination,
    }));
    expect(blobs.get).toHaveBeenCalledOnce();
    expect(blobs.deleteObject).toHaveBeenCalledOnce();
  });

  it('refuses a replacement that appears while the recovered destination is committed', async () => {
    const db = persistence([cleanupClaim([pendingPrivateArtifactItem(null)])]);
    const blobs = privateBlobPlatform();
    const original = await blobs.head();
    if (!original) throw new Error('Missing artifact fixture');
    vi.mocked(db.freezeItemDestination).mockImplementationOnce(async (_transaction, input) => {
      blobs.head.mockResolvedValue({ ...original, etag: 'replacement' });
      return input.destination;
    });

    await expect(service(db, blobs.platform).runCleanup()).resolves.toEqual({ status: 'terminal' });
    expect(blobs.deleteObject).not.toHaveBeenCalled();
  });

  it.each([
    ['a longer final segment', `https://account.r2.cloudflarestorage.com/workshop-private/x${artifactPathname}`],
    ['a query', `${privateArtifactUrl}?X-Amz-Signature=a`],
    ['another object', privateArtifactUrl.replace('1.0.0', '1.0.1')],
  ])('refuses to recover a private artifact whose URL has %s', async (_case, metadataUrl) => {
    const item = pendingPrivateArtifactItem(null);
    const db = persistence([cleanupClaim([item])]);
    const blobs = privateBlobPlatform(metadataUrl);

    await service(db, blobs.platform).runCleanup();

    expect(db.freezeItemDestination).not.toHaveBeenCalled();
    expect(blobs.deleteObject).not.toHaveBeenCalled();
    expect(db.recordBatchFailure).toHaveBeenCalledWith(transaction, expect.objectContaining({
      failure: expect.objectContaining({ retryable: false }),
    }));
  });

  it('recovers and deletes a Registry ReleaseDocument written before its ledger update', async () => {
    const item = pendingReleaseDocumentItem(null);
    const port = persistence([cleanupClaim([item])]);
    const blobs = releaseDocumentBlobPlatform();

    await expect(service(port, blobs.platform).runCleanup()).resolves.toEqual({
      status: 'completed',
    });
    expect(port.freezeItemDestination).toHaveBeenCalledWith(
      transaction,
      expect.objectContaining({ destination: releaseDocumentDestination }),
    );
    expect(blobs.get).toHaveBeenCalledWith(
      releaseDocumentPathname,
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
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
    expect(blobs.get).toHaveBeenCalledWith(pathname, expect.objectContaining({ signal: expect.any(AbortSignal) }));
    expect(port.freezeItemDestination).not.toHaveBeenCalled();
    expect(blobs.deleteObject).not.toHaveBeenCalled();
  });

  it('deletes a package-shared image handed off by two publications once and settles both items', async () => {
    const sharedPathname = buildWorkshopDymodReleaseAssetPathnameV2({ packageRecordId: ids.packageRecord, sha256 });
    const sharedUrl = publicationObjectUrl(publicOrigin, sharedPathname);
    const sharedDestination = { ...destination, url: sharedUrl, downloadUrl: getDownloadUrl(sharedUrl) };
    // Release 1.1.0 reused the object release 1.0.0 stored, so both rows name it.
    const first = pendingItem({ pathname: sharedPathname, destination: sharedDestination });
    const second = pendingItem({
      cleanupItemId: ids.item2,
      sourceReleasePublicationId: '01890d57-02d8-7cc1-98a1-123456789a08',
      sourceObjectId: '01890d57-02d8-7cc1-98a1-123456789a09',
      owner: { ...first.owner, version: '1.1.0' },
      pathname: sharedPathname,
      destination: sharedDestination,
    });
    const port = persistence([cleanupClaim([first, second])]);
    let exists = true;
    let inFlight = 0;
    let maxInFlight = 0;
    const touch = async <Result>(target: string, operation: () => Result): Promise<Result> => {
      if (!target.startsWith(sharedPathname.replace(/\.webp$/u, ''))) {
        throw new Error(`Unexpected Blob pathname ${target}`);
      }
      inFlight += 1;
      maxInFlight = Math.max(maxInFlight, inFlight);
      // Yield a full macrotask so overlapping Blob calls would interleave here.
      await new Promise<void>(resolve => { setImmediate(resolve); });
      try {
        return operation();
      } finally {
        inFlight -= 1;
      }
    };
    const objectMetadata = (): WorkshopBlobMetadata<'public'> => ({
      ...metadata(sharedUrl),
      pathname: sharedPathname,
    });
    const head = vi.fn(async (target: string) => touch(target, () => exists ? objectMetadata() : null));
    const get = vi.fn(async (target: string) => touch(target, () => exists ? {
      stream: new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(bytes);
          controller.close();
        },
      }),
      metadata: objectMetadata(),
    } : null));
    const deleteObject = vi.fn(async (target: string) => touch(target, () => {
      if (target === sharedPathname) exists = false;
    }));
    const platform = {
      environment: 'preview',
      publicStore: { access: 'public', head, get, delete: deleteObject, put: vi.fn() },
    } as unknown as WorkshopBlobPlatformPort;

    await expect(service(port, platform).runCleanup()).resolves.toEqual({ status: 'completed' });

    // The object was deleted once, by the first item; the second found it gone.
    expect(deleteObject.mock.calls.filter(([target]) => target === sharedPathname)).toHaveLength(1);
    expect(deleteObject).toHaveBeenCalledWith(
      `packages/${ids.packageRecord}/assets/${sha256}.og-512w-q88.jpg`,
      expect.anything(),
    );
    expect(maxInFlight).toBe(1);
    expect(vi.mocked(port.recordItemDeleted).mock.calls.map(([, input]) => input.cleanupItemId))
      .toEqual([ids.item, ids.item2]);
    expect(port.recordBatchFailure).not.toHaveBeenCalled();
  });
});
