import { describe, expect, it, jest } from '@jest/globals';

import {
  WORKSHOP_IMAGE_NORMALIZER_VERSION,
  WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE,
  WorkshopImageError,
  type NormalizedPrivateImageMetadataV1,
} from '@/modules/assets/domain';
import {
  buildPrivateImageBlobPathname,
  type ServerOwnedBlobPathname,
  type WorkshopBlobPlatformPort,
} from '@/platform/blob';

import type {
  ExpiredUploadCleanup,
  NormalizeImageClaim,
  PersistedPrivateImageObject,
  PrivateImagePreviewDescriptor,
  WorkshopImageAssetPersistence,
} from './persistence';
import { createWorkshopImageAssetService } from './service';

const claim: NormalizeImageClaim = Object.freeze({
  kind: 'claimed',
  uploadIntentId: '019b1022-8a8e-7a86-96e8-3d458ac37201',
  leaseId: '019b1022-8a8e-7a86-96e8-3d458ac37202',
  ownerProfileId: '019b1022-8a8e-7a86-96e8-3d458ac37203',
  packageRecordId: '019b1022-8a8e-7a86-96e8-3d458ac37204',
  draftId: '019b1022-8a8e-7a86-96e8-3d458ac37205',
  privateObjectId: '019b1022-8a8e-7a86-96e8-3d458ac37206',
  environment: 'preview',
  quarantinePathname: (
    'quarantine/019b1022-8a8e-7a86-96e8-3d458ac37201/source'
  ) as ServerOwnedBlobPathname,
  declaredByteLength: 1,
  uploadedByteLength: 1,
  uploadedContentType: 'image/png',
  uploadedEtag: 'source-etag',
  expiresAt: new Date('2030-01-01T00:00:00.000Z'),
  existingObject: null,
});

const normalizedBytes = Buffer.from('normalized');
const normalizedMetadata: NormalizedPrivateImageMetadataV1 = Object.freeze({
  normalizerVersion: WORKSHOP_IMAGE_NORMALIZER_VERSION,
  blobId: `sha256:${'a'.repeat(64)}`,
  sha256: 'a'.repeat(64),
  mimeType: WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE,
  width: 1,
  height: 1,
  byteLength: normalizedBytes.byteLength,
});
const canonicalPathname = buildPrivateImageBlobPathname({
  packageRecordId: claim.packageRecordId,
  draftId: claim.draftId,
  privateObjectId: claim.privateObjectId,
  sha256: normalizedMetadata.sha256,
});
const plannedObject: PersistedPrivateImageObject = Object.freeze({
  privateObjectId: claim.privateObjectId,
  sourceUploadIntentId: claim.uploadIntentId,
  ownerProfileId: claim.ownerProfileId,
  packageRecordId: claim.packageRecordId,
  environment: claim.environment,
  state: 'planned',
  pathname: canonicalPathname,
  blobUrl: null,
  etag: null,
  metadata: normalizedMetadata,
  referenceCount: 0,
  quotaReleasedAt: null,
});

function blobPlatform(overrides: Readonly<Record<string, unknown>> = {}) {
  const privateStore = {
    access: 'private' as const,
    get: jest.fn<WorkshopBlobPlatformPort['privateStore']['get']>(async () => {
      return {
        metadata: {
          pathname: claim.quarantinePathname,
          url: 'https://private-blob.example/source',
          contentType: claim.uploadedContentType,
          contentDisposition: 'inline',
          cacheControl: 'private, no-store',
          etag: claim.uploadedEtag,
          size: claim.uploadedByteLength,
          uploadedAt: new Date(0),
        },
        stream: new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(Uint8Array.of(1));
            controller.close();
          },
        }),
      };
    }),
    head: jest.fn(async () => null),
    put: jest.fn(async () => { throw new Error('unexpected put'); }),
    delete: jest.fn(async () => undefined),
    async handleUpload() { throw new Error('unexpected upload handler'); },
    ...overrides,
  };
  return {
    platform: {
      environment: 'preview',
      privateStore,
      publicStore: { ...privateStore, access: 'public' },
    } as unknown as WorkshopBlobPlatformPort,
    privateStore,
  };
}

function serviceWith(
  persistence: Partial<WorkshopImageAssetPersistence<void>>,
  platform: WorkshopBlobPlatformPort,
  normalizeImage: NonNullable<Parameters<typeof createWorkshopImageAssetService<void>>[0][
    'normalizeImage'
  ]>,
  maintenanceItemTimeoutMs?: number,
) {
  return createWorkshopImageAssetService({
    persistence: persistence as WorkshopImageAssetPersistence<void>,
    blobPlatform: platform,
    runTransaction: async (operation) => operation(undefined),
    uploadCallbackUrl: 'https://workshop.example/workshop/api/assets/uploads',
    normalizeImage,
    now: () => new Date('2029-01-01T00:00:00.000Z'),
    maintenanceItemTimeoutMs,
  });
}

function expiredCleanupCandidate(index: number): ExpiredUploadCleanup {
  return Object.freeze({
    uploadIntentId: `019b1022-8a8e-7a86-96e8-3d458ac3730${index}`,
    cleanupLeaseId: `019b1022-8a8e-7a86-96e8-3d458ac3740${index}`,
    cleanupAttemptCount: 1,
    ownerProfileId: claim.ownerProfileId,
    quarantinePathname: (
      `quarantine/019b1022-8a8e-7a86-96e8-3d458ac3730${index}/source`
    ) as ServerOwnedBlobPathname,
    privateObject: null,
  });
}

describe('Workshop image normalization lease fencing', () => {
  it('does not delete raw bytes when deterministic failure loses its lease CAS', async () => {
    const failNormalization = jest.fn(async () => ({
      ok: false as const,
      code: 'UPLOAD_INTENT_STATE_CONFLICT' as const,
    }));
    const blob = blobPlatform();
    const service = serviceWith({ failNormalization }, blob.platform, async () => {
      throw new WorkshopImageError('SOURCE_DECODE_FAILED', 'invalid source');
    });

    await expect(service.completeNormalization(claim)).rejects.toMatchObject({
      code: 'UPLOAD_INTENT_STATE_CONFLICT',
    });
    expect(failNormalization).toHaveBeenCalledTimes(1);
    expect(blob.privateStore.delete).not.toHaveBeenCalled();
    expect(blob.privateStore.put).not.toHaveBeenCalled();
  });

  it('does not start a canonical PUT after lease renewal loses ownership', async () => {
    const planNormalizedImage = jest.fn(async () => ({
      ok: true as const,
      value: plannedObject,
    }));
    const renewNormalizationLease = jest.fn(async () => ({
      ok: false as const,
      code: 'UPLOAD_INTENT_STATE_CONFLICT' as const,
    }));
    const blob = blobPlatform();
    const service = serviceWith(
      { planNormalizedImage, renewNormalizationLease },
      blob.platform,
      async () => ({ bytes: normalizedBytes, metadata: normalizedMetadata }),
    );

    await expect(service.completeNormalization(claim)).rejects.toMatchObject({
      code: 'UPLOAD_INTENT_STATE_CONFLICT',
    });
    expect(renewNormalizationLease).toHaveBeenCalledTimes(1);
    expect(blob.privateStore.put).not.toHaveBeenCalled();
    expect(blob.privateStore.delete).not.toHaveBeenCalled();
  });

  it('defers deterministic raw cleanup to the leased maintenance consumer', async () => {
    const failNormalization = jest.fn(async () => ({
      ok: true as const,
      value: undefined,
    }));
    const completeExpiredUpload = jest.fn(async () => true);
    const blob = blobPlatform();
    const service = serviceWith(
      { failNormalization, completeExpiredUpload },
      blob.platform,
      async () => {
        throw new WorkshopImageError('SOURCE_DECODE_FAILED', 'invalid source');
      },
    );
    const controller = new AbortController();

    await expect(service.completeNormalization(claim, {
      signal: controller.signal,
    })).rejects.toMatchObject({
      code: 'SOURCE_DECODE_FAILED',
    });
    expect(blob.privateStore.get).toHaveBeenCalledWith(
      claim.quarantinePathname,
      { signal: controller.signal, bodyTimeoutMs: 45_000 },
    );
    expect(failNormalization).toHaveBeenCalledTimes(1);
    expect(blob.privateStore.delete).not.toHaveBeenCalled();
    expect(completeExpiredUpload).not.toHaveBeenCalled();
  });
});

describe('Workshop image preview streaming', () => {
  it('forwards request cancellation without applying the normalization body deadline', async () => {
    const descriptor: PrivateImagePreviewDescriptor = {
      privateObjectId: claim.privateObjectId,
      pathname: canonicalPathname,
      mimeType: WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE,
      width: 1,
      height: 1,
      byteLength: normalizedBytes.byteLength,
      etag: 'preview-etag',
    };
    const stream = new Blob([normalizedBytes]).stream();
    const get = jest.fn<WorkshopBlobPlatformPort['privateStore']['get']>(async () => ({
      stream,
      metadata: {
        pathname: descriptor.pathname,
        url: 'https://private-blob.example/preview',
        contentType: descriptor.mimeType,
        contentDisposition: 'inline',
        cacheControl: 'private, no-store',
        etag: descriptor.etag,
        size: descriptor.byteLength,
        uploadedAt: new Date(0),
      },
    }));
    const blob = blobPlatform({ get });
    const service = serviceWith(
      {},
      blob.platform,
      async () => ({ bytes: normalizedBytes, metadata: normalizedMetadata }),
    );
    const controller = new AbortController();

    await expect(service.openPreview(descriptor, {
      signal: controller.signal,
    })).resolves.toMatchObject({ stream });
    expect(get).toHaveBeenCalledWith(descriptor.pathname, {
      signal: controller.signal,
    });
  });
});

describe('Workshop image maintenance liveness', () => {
  it('starts one bounded p-map batch and shares each item signal across delete and HEAD', async () => {
    const candidates = [1, 2, 3, 4].map(expiredCleanupCandidate);
    const deleteSignals = new Map<string, AbortSignal | undefined>();
    const headSignals = new Map<string, AbortSignal | undefined>();
    let startedCount = 0;
    let resolveStarted!: () => void;
    const allStarted = new Promise<void>((resolve) => { resolveStarted = resolve; });
    let releaseDeletes!: () => void;
    const deleteGate = new Promise<void>((resolve) => { releaseDeletes = resolve; });
    const blob = blobPlatform({
      delete: jest.fn(async (
        pathname: ServerOwnedBlobPathname,
        options?: Readonly<{ signal?: AbortSignal }>,
      ) => {
        deleteSignals.set(pathname, options?.signal);
        startedCount += 1;
        if (startedCount === candidates.length) resolveStarted();
        await deleteGate;
      }),
      head: jest.fn(async (
        pathname: ServerOwnedBlobPathname,
        options?: Readonly<{ signal?: AbortSignal }>,
      ) => {
        headSignals.set(pathname, options?.signal);
        return null;
      }),
    });
    const completeExpiredUpload = jest.fn(async () => true);
    const service = serviceWith(
      {
        claimExpiredUploads: async () => candidates,
        completeExpiredUpload,
        failExpiredUpload: async () => true,
      },
      blob.platform,
      async () => ({ bytes: normalizedBytes, metadata: normalizedMetadata }),
    );

    const resultPromise = service.runExpiryBatch(4);
    await allStarted;
    expect(startedCount).toBe(4);
    releaseDeletes();

    await expect(resultPromise).resolves.toEqual({
      claimedCount: 4,
      completedCount: 4,
      failedCount: 0,
    });
    expect(completeExpiredUpload).toHaveBeenCalledTimes(4);
    for (const candidate of candidates) {
      const deleteSignal = deleteSignals.get(candidate.quarantinePathname);
      expect(deleteSignal).toBeInstanceOf(AbortSignal);
      expect(headSignals.get(candidate.quarantinePathname)).toBe(deleteSignal);
    }
  });

  it('aborts slow provider work within the item budget and durably backs off failures', async () => {
    const candidates = [1, 2, 3, 4].map(expiredCleanupCandidate);
    const observedSignals: AbortSignal[] = [];
    const blob = blobPlatform({
      delete: jest.fn((
        _pathname: ServerOwnedBlobPathname,
        options?: Readonly<{ signal?: AbortSignal }>,
      ) => new Promise<void>((_resolve, reject) => {
        const signal = options?.signal;
        if (!signal) throw new Error('missing maintenance deadline');
        observedSignals.push(signal);
        signal.addEventListener('abort', () => reject(signal.reason), { once: true });
      })),
      head: jest.fn(async () => null),
    });
    const failExpiredUpload = jest.fn<
      WorkshopImageAssetPersistence<void>['failExpiredUpload']
    >(async () => true);
    const service = serviceWith(
      {
        claimExpiredUploads: async () => candidates,
        completeExpiredUpload: async () => true,
        failExpiredUpload,
      },
      blob.platform,
      async () => ({ bytes: normalizedBytes, metadata: normalizedMetadata }),
      10,
    );
    const startedAt = performance.now();

    await expect(service.runExpiryBatch(4)).resolves.toEqual({
      claimedCount: 4,
      completedCount: 0,
      failedCount: 4,
    });

    expect(performance.now() - startedAt).toBeLessThan(1_000);
    expect(observedSignals).toHaveLength(4);
    expect(observedSignals.every((signal) => signal.aborted)).toBe(true);
    expect(blob.privateStore.head).not.toHaveBeenCalled();
    expect(failExpiredUpload).toHaveBeenCalledTimes(4);
    for (const [transaction, record] of failExpiredUpload.mock.calls) {
      expect(transaction).toBeUndefined();
      expect(record).toMatchObject({
        failureCode: 'BLOB_DELETE_FAILED',
        failedAt: new Date('2029-01-01T00:00:00.000Z'),
        nextAttemptAt: new Date('2029-01-01T00:01:00.000Z'),
      });
    }
  });
});
