import {
  buildWorkshopDymodReleaseAssetPathnameV1,
  buildWorkshopDymodReleaseAssetPathnameV2,
} from '@daoyuan/content/workshop-identity/release-object-pathname';
import { createHash } from 'node:crypto';

import { getDownloadUrl } from '@vercel/blob';
import { describe, expect, it, vi } from 'vitest';

import {
  buildPrivateImageBlobPathname,
  type PutWorkshopBlobInput,
  type WorkshopBlobMetadata,
  type WorkshopBlobPlatformPort,
  type WorkshopBlobStorePort,
} from '@daoyuan/blob/workshop';
import type {
  PublicationAssetTask,
  PublicationFence,
  WorkshopPublicationPersistence,
} from './persistence';
import { PublicationImageVerificationError } from './image-verifier-error';
import {
  createWorkshopPublicationStepService,
  type PublicationImageVerifier,
} from './service';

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
const destinationPathname = buildWorkshopDymodReleaseAssetPathnameV1({
  packageRecordId,
  version: '1.0.0',
  sha256,
});
/** Where a profile v4 publication stores the image: shared by the package's releases. */
const sharedDestinationPathname = buildWorkshopDymodReleaseAssetPathnameV2({ packageRecordId, sha256 });
const publicOrigin = 'https://public.example';
const fence: PublicationFence = Object.freeze({
  releasePublicationId,
  attemptId,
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
    ? `${publicOrigin}/${pathname}`
    : `https://private.example/${pathname}`;
  return {
    pathname,
    url,
    ...(access === 'public' ? { downloadUrl: getDownloadUrl(url) } : {}),
    contentType: 'image/webp',
    contentDisposition: 'inline',
    cacheControl: 'public, max-age=31536000',
    etag,
    size: bytes.byteLength,
    uploadedAt: new Date(0),
  } as WorkshopBlobMetadata<Access>;
}

function blobPlatform(
  /** An object an earlier publication already stored at this public pathname. */
  stored: string | null = null,
  /** What the public store returns on readback; the written bytes by default. */
  readbackBytes: Uint8Array = bytes,
) {
  const sourceMetadata = metadata('private', sourcePathname, 'source-etag');
  let destinationMetadata: WorkshopBlobMetadata<'public'> | null = stored === null
    ? null
    : metadata('public', stored, 'stored-etag');
  const privateGet = vi.fn<WorkshopBlobStorePort<'private'>['get']>(async () => ({
    stream: stream(bytes),
    metadata: sourceMetadata,
  }));
  const publicGet = vi.fn<WorkshopBlobStorePort<'public'>['get']>(async () => (
    destinationMetadata === null
      ? null
      : { stream: stream(readbackBytes), metadata: destinationMetadata }
  ));
  const publicPut = vi.fn<WorkshopBlobStorePort<'public'>['put']>(
    async (input: PutWorkshopBlobInput) => {
      destinationMetadata = metadata('public', input.pathname, 'destination-etag');
      return {
        pathname: input.pathname,
        url: destinationMetadata.url,
        downloadUrl: destinationMetadata.downloadUrl,
        contentType: input.contentType,
        contentDisposition: 'inline',
        etag: 'destination-etag',
      };
    },
  );
  const unsupportedDelete = async () => {
    throw new Error('Unexpected Blob delete');
  };
  const publicHead = vi.fn<WorkshopBlobStorePort<'public'>['head']>(async () => destinationMetadata);
  const privateHead = vi.fn<WorkshopBlobStorePort<'private'>['head']>(async () => sourceMetadata);
  const publicStore: WorkshopBlobStorePort<'public'> = Object.freeze({
    access: 'public',
    get: publicGet,
    head: publicHead,
    put: publicPut,
    delete: unsupportedDelete,
  });
  const privateStore: WorkshopBlobPlatformPort['privateStore'] = Object.freeze({
    access: 'private',
    get: privateGet,
    head: privateHead,
    put: async () => {
      throw new Error('Unexpected private Blob write');
    },
    delete: unsupportedDelete,
  });
  return {
    platform: Object.freeze({
      environment: 'preview',
      publicStore,
      privateStore,
    }) satisfies WorkshopBlobPlatformPort,
    privateGet,
    privateHead,
    publicGet,
    publicHead,
    publicPut,
  };
}

function assetTask(pathname: string = destinationPathname): PublicationAssetTask {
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
      pathname,
      object: {
        kind: 'asset',
        assetId,
        normalizerVersion: 'static-lossless-webp-v3',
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
        normalizerVersion: 'static-lossless-webp-v3',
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

/** Persistence over one in-memory ledger row; every unlisted operation fails the test. */
function ledgerPersistence(task: PublicationAssetTask, options: Readonly<{
  reusable: boolean;
}>) {
  let status: 'planned' | 'verified' = 'planned';
  const transactions: unknown[] = [];
  const unsupported = async (): Promise<never> => {
    throw new Error('Unexpected publication persistence operation');
  };
  const reuseVerifiedSharedAssets = vi.fn(async (used: typeof transaction) => {
    transactions.push(used);
    const reusedCount = options.reusable && status === 'planned' ? 1 : 0;
    if (reusedCount === 1) status = 'verified';
    return { ok: true as const, value: { reusedCount } };
  });
  const listUnverifiedAssetObjectIds = vi.fn(async (used: typeof transaction) => {
    transactions.push(used);
    return { ok: true as const, value: status === 'verified' ? [] : [task.ledger.objectId] };
  });
  const listAssetTasks = vi.fn(async (
    _transaction: typeof transaction,
    _fence: PublicationFence,
    objectIds?: readonly string[],
  ) => ({
    ok: true as const,
    value: status === 'verified' || objectIds?.[0] !== task.ledger.objectId ? [] : [task],
  }));
  const recordPublishedObject = vi.fn(async () => {
    status = 'verified';
    return { ok: true as const, value: task.ledger };
  });
  const persistence = {
    readStatementTimestamp: unsupported,
    readStatus: unsupported,
    listOperations: unsupported,
    claimAttempt: unsupported,
    readRegistryHandoffFence: unsupported,
    assertCurrentAttempt: async () => ({ ok: true as const, value: undefined }),
    readPlanning: unsupported,
    readSealedBuild: unsupported,
    sealBuild: unsupported,
    reuseVerifiedSharedAssets,
    listUnverifiedAssetObjectIds,
    listAssetTasks,
    recordPublishedObject,
    readFinalization: unsupported,
    lockFinalization: unsupported,
    relockFinalization: unsupported,
    finalizeReleasePostCas: unsupported,
    finalize: unsupported,
    recordFailure: unsupported,
  } as WorkshopPublicationPersistence<typeof transaction>;
  return {
    persistence,
    reuseVerifiedSharedAssets,
    listUnverifiedAssetObjectIds,
    recordPublishedObject,
    transactions,
  };
}

/** Records every full image decode the service asks the platform for. */
function imageDecoder(verdict: () => Promise<void> = async () => undefined) {
  const decoded: Uint8Array[] = [];
  const verifyImage: PublicationImageVerifier = async (image) => {
    decoded.push(Uint8Array.from(image.bytes));
    return verdict();
  };
  return { verifyImage, decoded };
}

function stepService(
  persistence: WorkshopPublicationPersistence<typeof transaction>,
  blobs: ReturnType<typeof blobPlatform>,
  verifyImage: PublicationImageVerifier = imageDecoder().verifyImage,
) {
  let transactionCount = 0;
  const runTransaction = async <Result>(
    operation: (used: typeof transaction) => Promise<Result>,
  ): Promise<Result> => {
    transactionCount += 1;
    return operation(transaction);
  };
  const service = createWorkshopPublicationStepService({
    persistence,
    runTransaction,
    blobPlatform: blobs.platform,
    crypto: { resolve: () => { throw new Error('Unexpected crypto'); } },
    verifyImage,
  });
  return { service, transactionCount: () => transactionCount };
}

function expectNoBlobAccess(blobs: ReturnType<typeof blobPlatform>) {
  for (const operation of [
    blobs.privateHead, blobs.privateGet, blobs.publicHead, blobs.publicGet, blobs.publicPut,
  ]) {
    expect(operation).not.toHaveBeenCalled();
  }
}

describe('publication asset work', () => {
  it('does no Blob work when a lost step response replays after ledger verification', async () => {
    const ledger = ledgerPersistence(assetTask(), { reusable: false });
    const blobs = blobPlatform();
    const { service } = stepService(ledger.persistence, blobs);

    await expect(service.publishAsset(fence, objectId)).resolves.toEqual({
      verifiedCount: 1,
    });
    await expect(service.publishAsset(fence, objectId)).resolves.toEqual({
      verifiedCount: 1,
    });

    expect(blobs.privateGet).toHaveBeenCalledTimes(1);
    expect(blobs.publicGet).toHaveBeenCalledTimes(1);
    expect(blobs.publicPut).toHaveBeenCalledTimes(1);
    expect(ledger.recordPublishedObject).toHaveBeenCalledTimes(1);
  });

  it('lists no asset work for an image another release of the package already verified', async () => {
    const task = assetTask(sharedDestinationPathname);
    const ledger = ledgerPersistence(task, { reusable: true });
    const blobs = blobPlatform(sharedDestinationPathname);
    const { service, transactionCount } = stepService(ledger.persistence, blobs);

    await expect(service.listUnverifiedAssetObjectIds(fence)).resolves.toEqual({ objectIds: [] });

    // Reuse and listing share one transaction, so a settled image never gets a step.
    expect(transactionCount()).toBe(1);
    expect(ledger.transactions).toEqual([transaction, transaction]);
    expect(ledger.reuseVerifiedSharedAssets.mock.invocationCallOrder[0])
      .toBeLessThan(ledger.listUnverifiedAssetObjectIds.mock.invocationCallOrder[0]!);
    expect(ledger.recordPublishedObject).not.toHaveBeenCalled();
    expectNoBlobAccess(blobs);
  });

  it('uploads an image without a stored object once to its package-shared key and reads it back', async () => {
    const task = assetTask(sharedDestinationPathname);
    const ledger = ledgerPersistence(task, { reusable: false });
    const blobs = blobPlatform();
    const decoder = imageDecoder();
    const { service } = stepService(ledger.persistence, blobs, decoder.verifyImage);

    const work = await service.listUnverifiedAssetObjectIds(fence);
    expect(work).toEqual({ objectIds: [objectId] });
    expectNoBlobAccess(blobs);
    for (const id of work.objectIds) await service.publishAsset(fence, id);
    await expect(service.listUnverifiedAssetObjectIds(fence)).resolves.toEqual({ objectIds: [] });

    expect(blobs.publicPut).toHaveBeenCalledOnce();
    expect(blobs.publicPut).toHaveBeenCalledWith(expect.objectContaining({
      pathname: sharedDestinationPathname,
      contentType: 'image/webp',
    }));
    expect(blobs.publicGet).toHaveBeenCalledOnce();
    expect(blobs.publicGet).toHaveBeenCalledWith(sharedDestinationPathname, expect.anything());
    // The source bytes are fully decoded once; the readback is checked by length and hash.
    expect(decoder.decoded).toEqual([Uint8Array.from(bytes)]);
    const url = `${publicOrigin}/${sharedDestinationPathname}`;
    expect(ledger.recordPublishedObject).toHaveBeenCalledWith(transaction, expect.objectContaining({
      objectId,
      destination: expect.objectContaining({ url, downloadUrl: getDownloadUrl(url), etag: 'destination-etag' }),
    }));
  });

  it('stops on an internal defect instead of scheduling a retry', async () => {
    const task = assetTask(sharedDestinationPathname);
    const ledger = ledgerPersistence(task, { reusable: false });
    // A row the persistence port returns without its ledger breaks the step's own code.
    const broken = { ...task, ledger: undefined } as unknown as PublicationAssetTask;
    const persistence = { ...ledger.persistence, listAssetTasks: async () => ({ ok: true as const, value: [broken] }) };
    const blobs = blobPlatform();
    const { service } = stepService(persistence, blobs);

    const error = await service.publishAsset(fence, objectId).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(TypeError);
    expect(service.classifyFailure('publish_assets', error)).toEqual({
      failure: {
        code: 'PUBLICATION_FAILURE_CLASSIFICATION_FAILED',
        classification: 'object_write',
        retryable: false,
        safeMessage: 'Publication stopped on an unclassified internal failure',
      },
    });
    expectNoBlobAccess(blobs);
  });

  it('retries a Blob write the provider lost before the object became visible', async () => {
    const task = assetTask(sharedDestinationPathname);
    const ledger = ledgerPersistence(task, { reusable: false });
    const blobs = blobPlatform();
    // The binding's own error, as a raw R2 failure arrives: no code or retry flag.
    blobs.publicPut.mockRejectedValueOnce(new Error('put: We encountered an internal error. Please try again. (10001)'));
    const { service } = stepService(ledger.persistence, blobs);

    const error = await service.publishAsset(fence, objectId).catch((caught: unknown) => caught);

    expect(service.classifyFailure('publish_assets', error).failure).toMatchObject({
      code: 'PUBLICATION_INFRASTRUCTURE_FAILED',
      retryable: true,
    });
    expect(ledger.recordPublishedObject).not.toHaveBeenCalled();
  });

  it('verifies a stored package-shared object without a second PUT when no verified row exists', async () => {
    const task = assetTask(sharedDestinationPathname);
    const ledger = ledgerPersistence(task, { reusable: false });
    // An earlier run stored the bytes but never verified a ledger row for them.
    const blobs = blobPlatform(sharedDestinationPathname);
    const decoder = imageDecoder();
    const { service } = stepService(ledger.persistence, blobs, decoder.verifyImage);

    await expect(service.publishAsset(fence, objectId)).resolves.toEqual({ verifiedCount: 1 });

    expect(blobs.privateGet).not.toHaveBeenCalled();
    expect(decoder.decoded).toEqual([Uint8Array.from(bytes)]);
    expect(blobs.publicPut).not.toHaveBeenCalled();
    expect(blobs.publicGet).toHaveBeenCalledOnce();
    expect(ledger.recordPublishedObject).toHaveBeenCalledWith(transaction, expect.objectContaining({
      destination: expect.objectContaining({ etag: 'stored-etag' }),
    }));
  });

  it('refuses an existing image if its frozen source version has changed', async () => {
    const task = assetTask(sharedDestinationPathname);
    const ledger = ledgerPersistence(task, { reusable: false });
    const blobs = blobPlatform(sharedDestinationPathname);
    blobs.privateHead.mockResolvedValue(metadata('private', sourcePathname, 'changed-etag'));
    const { service } = stepService(ledger.persistence, blobs);

    await expect(service.publishAsset(fence, objectId)).rejects.toMatchObject({
      code: 'OBJECT_IDENTITY_CONFLICT', reason: 'etag-mismatch',
    });
    expect(ledger.recordPublishedObject).not.toHaveBeenCalled();
  });

  it('records no published object when the destination reads back different bytes', async () => {
    const task = assetTask(sharedDestinationPathname);
    const ledger = ledgerPersistence(task, { reusable: false });
    const blobs = blobPlatform(null, Buffer.from('X'.repeat(bytes.byteLength)));
    const decoder = imageDecoder();
    const { service } = stepService(ledger.persistence, blobs, decoder.verifyImage);

    await expect(service.publishAsset(fence, objectId)).rejects.toMatchObject({
      code: 'OBJECT_IDENTITY_CONFLICT',
    });
    expect(blobs.publicPut).toHaveBeenCalledOnce();
    expect(blobs.publicGet).toHaveBeenCalledOnce();
    expect(decoder.decoded).toEqual([Uint8Array.from(bytes)]);
    expect(ledger.recordPublishedObject).not.toHaveBeenCalled();
  });

  it('uploads nothing when the source image fails verification against its metadata', async () => {
    const task = assetTask(sharedDestinationPathname);
    const ledger = ledgerPersistence(task, { reusable: false });
    const blobs = blobPlatform();
    const decoder = imageDecoder(async () => {
      throw new PublicationImageVerificationError('digest_mismatch');
    });
    const { service } = stepService(ledger.persistence, blobs, decoder.verifyImage);

    await expect(service.publishAsset(fence, objectId)).rejects.toBeInstanceOf(
      PublicationImageVerificationError,
    );
    expect(blobs.publicPut).not.toHaveBeenCalled();
    expect(blobs.publicGet).not.toHaveBeenCalled();
    expect(ledger.recordPublishedObject).not.toHaveBeenCalled();
  });
});
