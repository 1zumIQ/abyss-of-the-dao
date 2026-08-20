import { createHash } from 'node:crypto';

import { getDownloadUrl } from '@vercel/blob';
import { describe, expect, it, vi } from 'vitest';

import {
  buildPrivateImageBlobPathname,
  buildReleaseImageBlobPathname,
  type PutWorkshopBlobInput,
  type WorkshopBlobMetadata,
  type WorkshopBlobPlatformPort,
  type WorkshopBlobStorePort,
} from '@/platform/blob';
import type {
  PublicationAssetTask,
  PublicationFence,
  WorkshopPublicationPersistence,
} from './persistence';
import { createWorkshopPublicationService } from './service';

vi.mock('./image-verifier', () => ({
  verifyNormalizedPublicationImage: vi.fn(async () => undefined),
}));

const transaction = Object.freeze({ kind: 'publication-assets-test' });
const releasePublicationId = '019b1022-8a8e-7a86-96e8-3d458ac37101';
const attemptId = '019b1022-8a8e-7a86-96e8-3d458ac37102';
const objectId = '019b1022-8a8e-7a86-96e8-3d458ac37103';
const packageRecordId = '019b1022-8a8e-7a86-96e8-3d458ac37104';
const draftId = '019b1022-8a8e-7a86-96e8-3d458ac37105';
const privateObjectId = '019b1022-8a8e-7a86-96e8-3d458ac37106';
const assetId = 'asset_019b1022-8a8e-7a86-96e8-3d458ac37107';
const bytes = Buffer.from('one bounded normalized image');
const sha256 = createHash('sha256').update(bytes).digest('hex');
const sourcePathname = buildPrivateImageBlobPathname({
  packageRecordId,
  draftId,
  privateObjectId,
  sha256,
});
const destinationPathname = buildReleaseImageBlobPathname({
  packageRecordId,
  version: '1.0.0',
  sha256,
});
const publicOrigin = 'https://public.example';
const destinationUrl = `${publicOrigin}/${destinationPathname}`;
const destinationDownloadUrl = getDownloadUrl(destinationUrl);
const fence: PublicationFence = Object.freeze({
  releasePublicationId,
  attemptId,
  generation: 1,
  workflowRunId: 'publication-assets-test-run',
});

function stream(body: Uint8Array): ReadableStream<Uint8Array> {
  return new ReadableStream({
    start(controller) {
      controller.enqueue(Uint8Array.from(body));
      controller.close();
    },
  });
}

function metadata<Access extends 'private' | 'public'>(
  access: Access,
  pathname: string,
  etag: string,
): WorkshopBlobMetadata<Access> {
  const url = access === 'public'
    ? destinationUrl
    : `https://private.example/${pathname}`;
  return {
    pathname,
    url,
    ...(access === 'public' ? { downloadUrl: destinationDownloadUrl } : {}),
    contentType: 'image/webp',
    contentDisposition: 'inline',
    cacheControl: 'public, max-age=31536000',
    etag,
    size: bytes.byteLength,
    uploadedAt: new Date(0),
  } as WorkshopBlobMetadata<Access>;
}

function blobPlatform() {
  const sourceMetadata = metadata('private', sourcePathname, 'source-etag');
  let destinationMetadata: WorkshopBlobMetadata<'public'> | null = null;
  const privateGet = vi.fn<WorkshopBlobStorePort<'private'>['get']>(async () => ({
    stream: stream(bytes),
    metadata: sourceMetadata,
  }));
  const publicGet = vi.fn<WorkshopBlobStorePort<'public'>['get']>(async () => (
    destinationMetadata === null
      ? null
      : { stream: stream(bytes), metadata: destinationMetadata }
  ));
  const publicPut = vi.fn<WorkshopBlobStorePort<'public'>['put']>(
    async (input: PutWorkshopBlobInput) => {
      destinationMetadata = metadata('public', input.pathname, 'destination-etag');
      return {
        pathname: input.pathname,
        url: destinationUrl,
        downloadUrl: destinationDownloadUrl,
        contentType: input.contentType,
        contentDisposition: 'inline',
        etag: 'destination-etag',
      };
    },
  );
  const unsupportedDelete = async () => {
    throw new Error('Unexpected Blob delete');
  };
  const publicStore: WorkshopBlobStorePort<'public'> = Object.freeze({
    access: 'public',
    get: publicGet,
    head: async () => destinationMetadata,
    put: publicPut,
    delete: unsupportedDelete,
  });
  const privateStore: WorkshopBlobPlatformPort['privateStore'] = Object.freeze({
    access: 'private',
    get: privateGet,
    head: async () => sourceMetadata,
    put: async () => {
      throw new Error('Unexpected private Blob write');
    },
    delete: unsupportedDelete,
    issueUploadGrant: async () => {
      throw new Error('Unexpected upload grant');
    },
    handleUpload: async () => {
      throw new Error('Unexpected upload handling');
    },
  });
  return {
    platform: Object.freeze({
      environment: 'preview',
      publicStore,
      privateStore,
    }) satisfies WorkshopBlobPlatformPort,
    privateGet,
    publicGet,
    publicPut,
  };
}

function assetTask(): PublicationAssetTask {
  const timestamp = '2026-07-27T00:00:00.000Z';
  return {
    ledger: {
      objectId,
      releasePublicationId,
      ordinal: 0,
      buildPlanHash: 'a'.repeat(64),
      objectInventoryHash: 'b'.repeat(64),
      owner: {
        packageRecordId,
        packageId: 'mod:publisher.snow',
        version: '1.0.0',
      },
      environment: 'preview',
      store: 'public',
      storeIdentity: 'workshop-preview-blob-public',
      publicOrigin,
      pathname: destinationPathname,
      object: {
        kind: 'asset',
        assetId,
        normalizerVersion: 'sharp-static-lossless-webp-v2',
        blobId: `sha256:${sha256}`,
        sha256,
        mimeType: 'image/webp',
        width: 1,
        height: 1,
        byteLength: bytes.byteLength,
        blurDataURL: 'data:image/webp;base64,AAAA',
      },
      status: 'planned',
      destination: null,
      createdAt: timestamp,
      writtenAt: null,
      verifiedAt: null,
      updatedAt: timestamp,
    },
    source: {
      assetId,
      sourceKind: 'draft_private',
      environment: 'preview',
      access: 'private',
      pathname: sourcePathname,
      etag: 'source-etag',
      metadata: {
        normalizerVersion: 'sharp-static-lossless-webp-v2',
        blobId: `sha256:${sha256}`,
        sha256,
        mimeType: 'image/webp',
        width: 1,
        height: 1,
        byteLength: bytes.byteLength,
        blurDataURL: 'data:image/webp;base64,AAAA',
      },
    },
  };
}

describe('publication asset work', () => {
  it('does no Blob work when a lost step response replays after ledger verification', async () => {
    let verified = false;
    const task = assetTask();
    const listAssetTasks = vi.fn(async (
      _transaction: typeof transaction,
      _fence: PublicationFence,
      objectIds?: readonly string[],
    ) => ({
      ok: true as const,
      value: verified || objectIds?.[0] !== objectId ? [] : [task],
    }));
    const recordObjectWritten = vi.fn(async () => ({
      ok: true as const,
      value: task.ledger,
    }));
    const recordObjectVerified = vi.fn(async () => {
      verified = true;
      return { ok: true as const, value: task.ledger };
    });
    const unsupported = async (): Promise<never> => {
      throw new Error('Unexpected publication persistence operation');
    };
    const persistence = {
      readStatementTimestamp: unsupported,
      readStatus: unsupported,
      listOperations: unsupported,
      prepareWorkflowDispatch: unsupported,
      registerManualRetry: unsupported,
      recordStartFailure: unsupported,
      recordWorkflowStarted: unsupported,
      claimAttempt: unsupported,
      renewLease: async () => ({
        ok: true as const,
        value: {
          ...fence,
          acquiredAt: '2026-07-27T00:00:00.000Z',
          renewedAt: '2026-07-27T00:00:01.000Z',
          expiresAt: '2026-07-27T00:10:01.000Z',
        },
      }),
      readPlanning: unsupported,
      planObjects: unsupported,
      listUnverifiedAssetObjectIds: async () => ({
        ok: true as const,
        value: { assetObjectCount: 1, objectIds: verified ? [] : [objectId] },
      }),
      listAssetTasks,
      recordObjectWritten,
      recordObjectVerified,
      readArtifactBuild: unsupported,
      freezeBuild: unsupported,
      readFinalization: unsupported,
      lockCurrentEligibility: unsupported,
      lockFinalization: unsupported,
      materializeRelease: unsupported,
      completeFinalization: unsupported,
      finalize: unsupported,
      recordFailure: unsupported,
    } as WorkshopPublicationPersistence<typeof transaction>;
    const blobs = blobPlatform();
    const service = createWorkshopPublicationService({
      persistence,
      runTransaction: async (operation) => operation(transaction),
      blobPlatform: blobs.platform,
      crypto: { resolve: () => { throw new Error('Unexpected crypto'); } },
    }).stepService;

    await expect(service.publishAsset(fence, objectId)).resolves.toEqual({
      verifiedCount: 1,
    });
    const readsAfterConfirmation = {
      source: blobs.privateGet.mock.calls.length,
      destination: blobs.publicGet.mock.calls.length,
    };
    await expect(service.publishAsset(fence, objectId)).resolves.toEqual({
      verifiedCount: 1,
    });

    expect(readsAfterConfirmation).toEqual({ source: 1, destination: 1 });
    expect(blobs.privateGet).toHaveBeenCalledTimes(1);
    expect(blobs.publicGet).toHaveBeenCalledTimes(1);
    expect(blobs.publicPut).toHaveBeenCalledTimes(1);
    expect(listAssetTasks).toHaveBeenCalledTimes(2);
    expect(listAssetTasks).toHaveBeenNthCalledWith(1, transaction, fence, [objectId]);
    expect(listAssetTasks).toHaveBeenNthCalledWith(2, transaction, fence, [objectId]);
    expect(recordObjectWritten).toHaveBeenCalledOnce();
    expect(recordObjectVerified).toHaveBeenCalledOnce();
  });
});
