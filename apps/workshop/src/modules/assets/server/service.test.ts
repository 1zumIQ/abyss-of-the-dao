import { createHash } from 'node:crypto';

import { describe, expect, it, vi } from 'vitest';

import {
  WORKSHOP_ASSET_IMAGE_NORMALIZER_VERSION,
  WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE,
  WorkshopImageError,
  type NormalizedPrivateImageMetadata,
} from '@/modules/assets/domain';
import {
  buildPrivateImageBlobPathname,
  type ServerOwnedBlobPathname,
  type WorkshopBlobPlatformPort,
} from '@/platform/blob';

import type {
  DraftAssetPreviewDescriptor,
  ExpiredUploadCleanup,
  NormalizeImageClaim,
  PersistedPrivateImageObject,
  PrivateImagePreviewDescriptor,
  ReservedImageClaim,
  WorkshopImageAssetPersistence,
} from './persistence';
import {
  createWorkshopImageAssetService,
  type WorkshopImageNormalizer,
} from './service';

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
  purpose: 'asset',
  expiresAt: new Date('2030-01-01T00:00:00.000Z'),
  existingObject: null,
});

const reservedClaim: ReservedImageClaim = Object.freeze({
  kind: 'reserved',
  uploadIntentId: claim.uploadIntentId,
  environment: claim.environment,
  quarantinePathname: claim.quarantinePathname,
  declaredByteLength: claim.declaredByteLength,
});

const normalizedBytes = Buffer.from('normalized');
const normalizedSha256 = createHash('sha256').update(normalizedBytes).digest('hex');
const normalizedMetadata: NormalizedPrivateImageMetadata = Object.freeze({
  normalizerVersion: WORKSHOP_ASSET_IMAGE_NORMALIZER_VERSION,
  blobId: `sha256:${normalizedSha256}`,
  sha256: normalizedSha256,
  mimeType: WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE,
  width: 1,
  height: 1,
  byteLength: normalizedBytes.byteLength,
  blurDataURL: 'data:image/webp;base64,AAAA',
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
    get: vi.fn<WorkshopBlobPlatformPort['privateStore']['get']>(async () => {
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
    head: vi.fn(async () => null),
    put: vi.fn(async () => { throw new Error('unexpected put'); }),
    delete: vi.fn(async () => undefined),
    async issueUploadGrant() { throw new Error('unexpected upload grant'); },
    async handleUpload() { throw new Error('unexpected upload handler'); },
    ...overrides,
  };
  const publicStore = { ...privateStore, access: 'public' as const };
  return {
    platform: {
      environment: 'preview',
      privateStore,
      publicStore,
    } as unknown as WorkshopBlobPlatformPort,
    privateStore,
    publicStore,
  };
}

function serviceWith(
  persistence: Partial<WorkshopImageAssetPersistence<void>>,
  platform: WorkshopBlobPlatformPort,
  normalizeImage: NonNullable<Parameters<typeof createWorkshopImageAssetService<void>>[0][
    'normalizeImage'
  ]>,
  maintenanceItemTimeoutMs?: number,
  normalizationComputeTimeoutMs?: number,
  deferTask?: (task: () => Promise<void>) => void,
  deferCleanupOutbox?: (outboxId: string) => void,
) {
  return createWorkshopImageAssetService({
    persistence: {
      releaseNormalization: vi.fn(async () => undefined),
      ...persistence,
    } as WorkshopImageAssetPersistence<void>,
    blobPlatform: platform,
    runTransaction: async (operation) => operation(undefined),
    uploadCallbackUrl:
      'https://workshop.example/workshop/api/internal/blob/upload-completed',
    normalizeImage,
    now: () => new Date('2029-01-01T00:00:00.000Z'),
    maintenanceItemTimeoutMs,
    normalizationComputeTimeoutMs,
    deferTask,
    deferCleanupOutbox,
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

describe('Workshop reserved upload reconciliation', () => {
  it('confirms the server-owned quarantine object before recording it as uploaded', async () => {
    const controller = new AbortController();
    const head = vi.fn(async () => ({
      pathname: reservedClaim.quarantinePathname,
      url: 'https://private-blob.example/source',
      contentType: 'image/png',
      contentDisposition: 'inline',
      cacheControl: 'private, no-store',
      etag: 'source-etag',
      size: reservedClaim.declaredByteLength,
      uploadedAt: new Date(0),
    }));
    const recordUploadCallback = vi.fn(async () => ({
      ok: true as const,
      value: undefined,
    }));
    const blob = blobPlatform({ head });
    const service = serviceWith(
      { recordUploadCallback },
      blob.platform,
      async () => ({ bytes: normalizedBytes, metadata: normalizedMetadata }),
    );

    await service.reconcileReservedUpload(reservedClaim, { signal: controller.signal });

    expect(head).toHaveBeenCalledWith(
      reservedClaim.quarantinePathname,
      { signal: controller.signal },
    );
    expect(recordUploadCallback).toHaveBeenCalledWith(undefined, {
      environment: reservedClaim.environment,
      uploadIntentId: reservedClaim.uploadIntentId,
      metadata: {
        pathname: reservedClaim.quarantinePathname,
        byteLength: reservedClaim.declaredByteLength,
        contentType: 'image/png',
        etag: 'source-etag',
      },
      uploadedAt: new Date('2029-01-01T00:00:00.000Z'),
    });
  });

  it.each([
    {
      contentType: 'application/octet-stream',
      size: reservedClaim.declaredByteLength,
      code: 'SOURCE_MEDIA_TYPE_UNSUPPORTED',
    },
    {
      contentType: 'image/png',
      size: reservedClaim.declaredByteLength + 1,
      code: 'UPLOAD_DECLARED_SIZE_MISMATCH',
    },
  ])('rejects quarantine metadata that fails $code validation', async ({
    contentType,
    size,
    code,
  }) => {
    const recordUploadCallback = vi.fn();
    const blob = blobPlatform({
      head: vi.fn(async () => ({
        pathname: reservedClaim.quarantinePathname,
        url: 'https://private-blob.example/source',
        contentType,
        contentDisposition: 'inline',
        cacheControl: 'private, no-store',
        etag: 'source-etag',
        size,
        uploadedAt: new Date(0),
      })),
    });
    const service = serviceWith(
      { recordUploadCallback },
      blob.platform,
      async () => ({ bytes: normalizedBytes, metadata: normalizedMetadata }),
    );

    await expect(service.reconcileReservedUpload(reservedClaim)).rejects.toMatchObject({ code });
    expect(recordUploadCallback).not.toHaveBeenCalled();
  });
});

describe('Workshop image normalization lease fencing', () => {
  it('finalizes an attested canonical write without a preflight or readback', async () => {
    const gcOutboxId = '019b1022-8a8e-7a86-96e8-3d458ac37209';
    const planNormalizedImage = vi.fn(async () => ({
      ok: true as const,
      value: plannedObject,
    }));
    const renewNormalizationLease = vi.fn(async () => ({
      ok: true as const,
      value: undefined,
    }));
    const finalizeNormalization = vi.fn(async () => ({
      ok: true as const,
      value: { metadata: normalizedMetadata, gcOutboxId },
    }));
    const put = vi.fn(async () => ({
      pathname: canonicalPathname,
      url: 'https://private-blob.example/canonical',
      contentType: WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE,
      contentDisposition: 'inline',
      etag: 'canonical-etag',
      verifiedSha256: normalizedSha256,
    }));
    const deferred: Array<() => Promise<void>> = [];
    const deferTask = vi.fn((task: () => Promise<void>) => { deferred.push(task); });
    const deferCleanupOutbox = vi.fn();
    const blob = blobPlatform({ put });
    const service = serviceWith(
      {
        planNormalizedImage,
        renewNormalizationLease,
        finalizeNormalization,
        failNormalization: vi.fn(async () => ({
          ok: true as const,
          value: { gcOutboxId: null },
        })),
      },
      blob.platform,
      async () => ({ bytes: normalizedBytes, metadata: normalizedMetadata }),
      undefined,
      undefined,
      deferTask,
      deferCleanupOutbox,
    );

    await expect(service.completeNormalization(claim)).resolves.toMatchObject({
      schemaVersion: 2,
      data: { status: 'ready' },
    });

    expect(put).toHaveBeenCalledWith(expect.objectContaining({
      pathname: canonicalPathname,
      expectedSha256: normalizedSha256,
    }));
    expect(blob.privateStore.get).toHaveBeenCalledOnce();
    expect(blob.privateStore.head).not.toHaveBeenCalled();
    expect(blob.privateStore.delete).not.toHaveBeenCalled();
    expect(deferTask).toHaveBeenCalledOnce();
    expect(deferCleanupOutbox).toHaveBeenCalledWith(gcOutboxId);
    expect(deferred).toHaveLength(1);

    await deferred[0]!();

    expect(blob.privateStore.delete).toHaveBeenCalledWith(
      claim.quarantinePathname,
      { signal: undefined },
    );
    expect(blob.privateStore.head).toHaveBeenCalledWith(
      claim.quarantinePathname,
      { signal: undefined },
    );
  });

  it('fully verifies an unattested canonical write before finalizing it', async () => {
    const planNormalizedImage = vi.fn(async () => ({
      ok: true as const,
      value: plannedObject,
    }));
    const renewNormalizationLease = vi.fn(async () => ({
      ok: true as const,
      value: undefined,
    }));
    const finalizeNormalization = vi.fn(async () => ({
      ok: true as const,
      value: { metadata: normalizedMetadata, gcOutboxId: null },
    }));
    const canonicalRead = {
      metadata: {
        pathname: canonicalPathname,
        url: 'https://private-blob.example/canonical',
        contentType: WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE,
        contentDisposition: 'inline',
        cacheControl: 'private, no-store',
        etag: 'canonical-etag',
        size: normalizedBytes.byteLength,
        uploadedAt: new Date(0),
      },
      stream: new Blob([normalizedBytes]).stream(),
    };
    const rawRead = blobPlatform().privateStore.get;
    const get = vi.fn<WorkshopBlobPlatformPort['privateStore']['get']>()
      .mockImplementationOnce(rawRead)
      .mockResolvedValueOnce(canonicalRead);
    const put = vi.fn(async () => ({
      pathname: canonicalPathname,
      url: canonicalRead.metadata.url,
      contentType: WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE,
      contentDisposition: 'inline',
      etag: canonicalRead.metadata.etag,
    }));
    const deferred: Array<() => Promise<void>> = [];
    const blob = blobPlatform({
      get,
      put,
      head: vi.fn(async () => null),
    });
    const service = serviceWith(
      { planNormalizedImage, renewNormalizationLease, finalizeNormalization },
      blob.platform,
      async () => ({ bytes: normalizedBytes, metadata: normalizedMetadata }),
      undefined,
      undefined,
      (task) => { deferred.push(task); },
    );

    await expect(service.completeNormalization(claim)).resolves.toMatchObject({
      data: { status: 'ready' },
    });

    expect(get).toHaveBeenCalledTimes(2);
    expect(get).toHaveBeenLastCalledWith(canonicalPathname, {
      bodyTimeoutMs: 45_000,
    });
    expect(blob.privateStore.head).not.toHaveBeenCalled();
    expect(deferred).toHaveLength(1);
  });

  it('does not delete raw bytes when deterministic failure loses its lease CAS', async () => {
    const failNormalization = vi.fn(async () => ({
      ok: false as const,
      code: 'UPLOAD_INTENT_STATE_CONFLICT' as const,
    }));
    const releaseNormalization = vi.fn(async () => undefined);
    const blob = blobPlatform();
    const service = serviceWith(
      { failNormalization, releaseNormalization },
      blob.platform,
      async () => {
        throw new WorkshopImageError('SOURCE_DECODE_FAILED', 'invalid source');
      },
    );

    await expect(service.completeNormalization(claim)).rejects.toMatchObject({
      code: 'UPLOAD_INTENT_STATE_CONFLICT',
    });
    expect(failNormalization).toHaveBeenCalledTimes(1);
    expect(releaseNormalization).toHaveBeenCalledWith(undefined, {
      claim,
      releasedAt: new Date('2029-01-01T00:00:00.000Z'),
    });
    expect(blob.privateStore.delete).not.toHaveBeenCalled();
    expect(blob.privateStore.put).not.toHaveBeenCalled();
  });

  it('does not start a canonical PUT after lease renewal loses ownership', async () => {
    const planNormalizedImage = vi.fn(async () => ({
      ok: true as const,
      value: plannedObject,
    }));
    const renewNormalizationLease = vi.fn(async () => ({
      ok: false as const,
      code: 'UPLOAD_INTENT_STATE_CONFLICT' as const,
    }));
    const releaseNormalization = vi.fn(async () => undefined);
    const blob = blobPlatform();
    const service = serviceWith(
      { planNormalizedImage, renewNormalizationLease, releaseNormalization },
      blob.platform,
      async () => ({ bytes: normalizedBytes, metadata: normalizedMetadata }),
    );

    await expect(service.completeNormalization(claim)).rejects.toMatchObject({
      code: 'UPLOAD_INTENT_STATE_CONFLICT',
    });
    expect(renewNormalizationLease).toHaveBeenCalledTimes(1);
    expect(releaseNormalization).toHaveBeenCalledTimes(1);
    expect(blob.privateStore.put).not.toHaveBeenCalled();
    expect(blob.privateStore.delete).not.toHaveBeenCalled();
  });

  it('defers deterministic raw cleanup to the leased maintenance consumer', async () => {
    const failNormalization = vi.fn(async () => ({
      ok: true as const,
      value: { gcOutboxId: null },
    }));
    const completeExpiredUpload = vi.fn(async () => Object.freeze({
      status: 'completed' as const,
    }));
    const releaseNormalization = vi.fn(async () => undefined);
    const blob = blobPlatform();
    const service = serviceWith(
      { failNormalization, completeExpiredUpload, releaseNormalization },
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
    expect(releaseNormalization).not.toHaveBeenCalled();
    expect(blob.privateStore.delete).not.toHaveBeenCalled();
    expect(completeExpiredUpload).not.toHaveBeenCalled();
  });

  it('routes an LQIP failure through the shared failure ledger before any attach or Blob cleanup',
    async () => {
      const failNormalization = vi.fn(async () => ({
        ok: true as const,
        value: { gcOutboxId: null },
      }));
      const planNormalizedImage = vi.fn();
      const renewNormalizationLease = vi.fn();
      const finalizeNormalization = vi.fn();
      const attachImage = vi.fn();
      const releaseNormalization = vi.fn(async () => undefined);
      const blob = blobPlatform();
      const service = serviceWith(
        {
          failNormalization,
          planNormalizedImage,
          renewNormalizationLease,
          finalizeNormalization,
          attachImage,
          releaseNormalization,
        },
        blob.platform,
        async () => {
          throw new WorkshopImageError(
            'NORMALIZATION_FAILED',
            'Image normalization did not produce a valid WebP LQIP',
          );
        },
      );

      await expect(service.completeNormalization(claim)).rejects.toMatchObject({
        code: 'NORMALIZATION_FAILED',
        message: expect.stringContaining('LQIP'),
      });
      expect(failNormalization).toHaveBeenCalledWith(undefined, expect.objectContaining({
        claim,
        failureCode: 'NORMALIZATION_FAILED',
        failedAt: new Date('2029-01-01T00:00:00.000Z'),
        gcOutboxId: expect.any(String),
      }));
      expect(planNormalizedImage).not.toHaveBeenCalled();
      expect(renewNormalizationLease).not.toHaveBeenCalled();
      expect(finalizeNormalization).not.toHaveBeenCalled();
      expect(releaseNormalization).not.toHaveBeenCalled();
      expect(attachImage).not.toHaveBeenCalled();
      expect(blob.privateStore.put).not.toHaveBeenCalled();
      expect(blob.privateStore.delete).not.toHaveBeenCalled();
    });

  it('releases the database permit before a pre-aborted request returns', async () => {
    const releaseNormalization = vi.fn(async () => undefined);
    const normalizeImage = vi.fn(async () => ({
      bytes: normalizedBytes,
      metadata: normalizedMetadata,
    }));
    const blob = blobPlatform();
    const service = serviceWith(
      { releaseNormalization },
      blob.platform,
      normalizeImage,
    );
    const controller = new AbortController();
    controller.abort(new DOMException('request closed', 'AbortError'));

    await expect(service.completeNormalization(claim, {
      signal: controller.signal,
    })).rejects.toMatchObject({ name: 'AbortError' });
    expect(blob.privateStore.get).not.toHaveBeenCalled();
    expect(normalizeImage).not.toHaveBeenCalled();
    expect(releaseNormalization).toHaveBeenCalledTimes(1);
  });

  it('releases the database permit after transient Blob and compute failures', async () => {
    const releaseAfterBlobFailure = vi.fn(async () => undefined);
    const blobFailure = blobPlatform({
      get: vi.fn(async () => {
        throw new Error('transient Blob outage');
      }),
    });
    const blobFailureService = serviceWith(
      { releaseNormalization: releaseAfterBlobFailure },
      blobFailure.platform,
      async () => ({ bytes: normalizedBytes, metadata: normalizedMetadata }),
    );

    await expect(blobFailureService.completeNormalization(claim))
      .rejects.toThrow('transient Blob outage');
    expect(releaseAfterBlobFailure).toHaveBeenCalledTimes(1);

    const releaseAfterComputeFailure = vi.fn(async () => undefined);
    const computeFailure = blobPlatform();
    const computeFailureService = serviceWith(
      { releaseNormalization: releaseAfterComputeFailure },
      computeFailure.platform,
      async () => {
        throw new Error('transient Sharp worker failure');
      },
    );

    await expect(computeFailureService.completeNormalization(claim))
      .rejects.toThrow('transient Sharp worker failure');
    expect(releaseAfterComputeFailure).toHaveBeenCalledTimes(1);
  });

  it('binds caller cancellation and one total compute deadline to the claimed permit',
    async () => {
      const releaseNormalization = vi.fn(async () => undefined);
      const controller = new AbortController();
      const normalizeImage = vi.fn<WorkshopImageNormalizer>(async (
        _input,
        options,
      ): Promise<never> => {
        expect(options).toEqual({
          signal: controller.signal,
          timeoutMs: 1_234,
        });
        throw new Error('compute stopped');
      });
      const blob = blobPlatform();
      const service = serviceWith(
        { releaseNormalization },
        blob.platform,
        normalizeImage,
        undefined,
        1_234,
      );

      await expect(service.completeNormalization(claim, {
        signal: controller.signal,
      })).rejects.toThrow('compute stopped');
      expect(normalizeImage).toHaveBeenCalledTimes(1);
      expect(releaseNormalization).toHaveBeenCalledTimes(1);
    });
});

describe('Workshop image preview streaming', () => {
  const privateDescriptor: PrivateImagePreviewDescriptor = {
    privateObjectId: claim.privateObjectId,
    pathname: canonicalPathname,
    blobId: `sha256:${normalizedSha256}`,
    sha256: normalizedSha256,
    mimeType: WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE,
    width: 1,
    height: 1,
    byteLength: normalizedBytes.byteLength,
    etag: 'preview-etag',
  };
  const draftDescriptor: DraftAssetPreviewDescriptor = {
    store: 'public',
    pathname: canonicalPathname,
    blobId: privateDescriptor.blobId,
    sha256: privateDescriptor.sha256,
    mimeType: privateDescriptor.mimeType,
    width: privateDescriptor.width,
    height: privateDescriptor.height,
    byteLength: privateDescriptor.byteLength,
    etag: 'release-etag',
  };

  function previewService(
    get: WorkshopBlobPlatformPort['privateStore']['get'],
  ) {
    const blob = blobPlatform({ get });
    return {
      blob,
      service: serviceWith(
        {},
        blob.platform,
        async () => ({ bytes: normalizedBytes, metadata: normalizedMetadata }),
      ),
    };
  }

  function privateRead(
    stream: ReadableStream<Uint8Array>,
    metadata: Readonly<Record<string, unknown>> = {},
  ) {
    return {
      stream,
      metadata: {
        pathname: privateDescriptor.pathname,
        url: 'https://private-blob.example/preview',
        contentType: privateDescriptor.mimeType,
        contentDisposition: 'inline',
        cacheControl: 'private, no-store',
        etag: privateDescriptor.etag,
        size: privateDescriptor.byteLength,
        uploadedAt: new Date(0),
        ...metadata,
      },
    };
  }

  it('buffers and verifies the complete private image before exposing a new stream', async () => {
    const providerStream = new Blob([normalizedBytes]).stream();
    const get = vi.fn<WorkshopBlobPlatformPort['privateStore']['get']>(
      async () => privateRead(providerStream),
    );
    const { service } = previewService(get);
    const controller = new AbortController();

    const opened = await service.openPreview(privateDescriptor, {
      signal: controller.signal,
    });

    expect(opened.stream).not.toBe(providerStream);
    const returnedBytes = Buffer.from(await new Response(opened.stream).arrayBuffer());
    expect(returnedBytes).toEqual(normalizedBytes);
    expect(get).toHaveBeenCalledWith(privateDescriptor.pathname, {
      signal: controller.signal,
    });
  });

  it('opens and fully verifies inherited Draft assets only from the public store', async () => {
    const providerStream = new Blob([normalizedBytes]).stream();
    const get = vi.fn<WorkshopBlobPlatformPort['publicStore']['get']>(async () => ({
      stream: providerStream,
      metadata: {
        pathname: draftDescriptor.pathname,
        url: 'https://public-blob.example/preview',
        downloadUrl: 'https://public-blob.example/preview?download=1',
        contentType: draftDescriptor.mimeType,
        contentDisposition: 'inline',
        cacheControl: 'public, max-age=31536000, immutable',
        etag: draftDescriptor.etag,
        size: draftDescriptor.byteLength,
        uploadedAt: new Date(0),
      },
    }));
    const blob = blobPlatform({ get });
    const service = serviceWith(
      {},
      blob.platform,
      async () => ({ bytes: normalizedBytes, metadata: normalizedMetadata }),
    );

    const opened = await service.openDraftAssetPreview(draftDescriptor);

    expect(opened.stream).not.toBe(providerStream);
    const returnedBytes = Buffer.from(await new Response(opened.stream).arrayBuffer());
    expect(returnedBytes).toEqual(normalizedBytes);
    expect(blob.publicStore.get).toHaveBeenCalledWith(draftDescriptor.pathname, undefined);
  });

  it('rejects same-length tampering before exposing a response stream', async () => {
    const corruptBytes = normalizedBytes.slice();
    corruptBytes[0] = (corruptBytes[0] ?? 0) ^ 0xff;
    const get = vi.fn<WorkshopBlobPlatformPort['privateStore']['get']>(
      async () => privateRead(new Blob([corruptBytes]).stream()),
    );
    const { service } = previewService(get);

    await expect(service.openPreview(privateDescriptor)).rejects.toMatchObject({
      code: 'PRIVATE_IMAGE_NOT_AVAILABLE',
    });
  });

  it('rejects a poisoned Blob identity before contacting the provider', async () => {
    const get = vi.fn<WorkshopBlobPlatformPort['privateStore']['get']>();
    const { service } = previewService(get);

    await expect(service.openPreview({
      ...privateDescriptor,
      blobId: `sha256:${'f'.repeat(64)}`,
    })).rejects.toMatchObject({ code: 'PRIVATE_IMAGE_NOT_AVAILABLE' });
    expect(get).not.toHaveBeenCalled();
  });

  it.each([
    ['pathname', { pathname: 'packages/other/drafts/asset.webp' }],
    ['MIME type', { contentType: 'image/png' }],
    ['size', { size: privateDescriptor.byteLength + 1 }],
    ['ETag', { etag: 'other-etag' }],
  ])('rejects provider %s drift and cancels its unread body', async (_label, drift) => {
    const providerStream = new ReadableStream<Uint8Array>();
    const cancel = vi.spyOn(providerStream, 'cancel');
    const get = vi.fn<WorkshopBlobPlatformPort['privateStore']['get']>(
      async () => privateRead(providerStream, drift),
    );
    const { service } = previewService(get);

    await expect(service.openPreview(privateDescriptor)).rejects.toMatchObject({
      code: 'PRIVATE_IMAGE_NOT_AVAILABLE',
    });
    expect(cancel).toHaveBeenCalledTimes(1);
  });

  it('rejects actual streamed byte-length drift before exposing a response stream', async () => {
    const get = vi.fn<WorkshopBlobPlatformPort['privateStore']['get']>(
      async () => privateRead(new Blob([normalizedBytes.subarray(1)]).stream()),
    );
    const { service } = previewService(get);

    await expect(service.openPreview(privateDescriptor)).rejects.toMatchObject({
      code: 'WORKSHOP_BLOB_READ_SIZE_MISMATCH',
    });
  });

  it('serves exactly 8 MiB through 64 KiB views of one verified buffer', async () => {
    const bytes = Buffer.alloc(8 * 1024 * 1024, 0x5a);
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    const descriptor: PrivateImagePreviewDescriptor = {
      ...privateDescriptor,
      pathname: buildPrivateImageBlobPathname({
        packageRecordId: claim.packageRecordId,
        draftId: claim.draftId,
        privateObjectId: claim.privateObjectId,
        sha256,
      }),
      blobId: `sha256:${sha256}`,
      sha256,
      byteLength: bytes.byteLength,
    };
    const get = vi.fn<WorkshopBlobPlatformPort['privateStore']['get']>(async () => ({
      ...privateRead(new Blob([bytes]).stream()),
      metadata: {
        ...privateRead(new ReadableStream()).metadata,
        pathname: descriptor.pathname,
        size: descriptor.byteLength,
      },
    }));
    const { service } = previewService(get);
    const opened = await service.openPreview(descriptor);
    const reader = opened.stream.getReader();
    let chunkCount = 0;
    let byteLength = 0;
    for (;;) {
      const result = await reader.read();
      if (result.done) break;
      chunkCount += 1;
      byteLength += result.value.byteLength;
    }

    expect(byteLength).toBe(bytes.byteLength);
    expect(chunkCount).toBe(128);
  });

  it('preserves request abort while the provider body is being buffered', async () => {
    const controller = new AbortController();
    let bodyStarted!: () => void;
    const started = new Promise<void>((resolve) => { bodyStarted = resolve; });
    const get = vi.fn<WorkshopBlobPlatformPort['privateStore']['get']>(
      async (_pathname, options) => privateRead(new ReadableStream<Uint8Array>({
        pull(streamController) {
          bodyStarted();
          options?.signal?.addEventListener('abort', () => {
            streamController.error(options.signal?.reason);
          }, { once: true });
        },
      })),
    );
    const { service } = previewService(get);
    const opening = service.openPreview(privateDescriptor, { signal: controller.signal });
    await started;

    controller.abort(new DOMException('The request was aborted', 'AbortError'));

    await expect(opening).rejects.toMatchObject({ name: 'AbortError' });
    expect(get).toHaveBeenCalledWith(privateDescriptor.pathname, {
      signal: controller.signal,
    });
  });
});

describe('Workshop image maintenance liveness', () => {
  it('claims one exact upload identity and shares its deadline across delete and HEAD', async () => {
    const candidate = expiredCleanupCandidate(1);
    let deleteSignal: AbortSignal | undefined;
    let headSignal: AbortSignal | undefined;
    const blob = blobPlatform({
      delete: vi.fn(async (
        _pathname: ServerOwnedBlobPathname,
        options?: Readonly<{ signal?: AbortSignal }>,
      ) => {
        deleteSignal = options?.signal;
      }),
      head: vi.fn(async (
        _pathname: ServerOwnedBlobPathname,
        options?: Readonly<{ signal?: AbortSignal }>,
      ) => {
        headSignal = options?.signal;
        return null;
      }),
    });
    const claimExpiredUpload = vi.fn(async () => Object.freeze({
      status: 'claimed' as const,
      cleanup: candidate,
      gcOutboxId: null,
    }));
    const completeExpiredUpload = vi.fn(async () => Object.freeze({
      status: 'completed' as const,
    }));
    const service = serviceWith(
      {
        claimExpiredUpload,
        completeExpiredUpload,
      },
      blob.platform,
      async () => ({ bytes: normalizedBytes, metadata: normalizedMetadata }),
    );

    await expect(service.runExpiryCleanup(candidate.uploadIntentId)).resolves.toEqual({
      status: 'completed',
    });
    expect(claimExpiredUpload).toHaveBeenCalledWith(undefined, expect.objectContaining({
      uploadIntentId: candidate.uploadIntentId,
    }));
    expect(blob.privateStore.delete).toHaveBeenCalledWith(
      candidate.quarantinePathname,
      { signal: expect.any(AbortSignal) },
    );
    expect(deleteSignal).toBeInstanceOf(AbortSignal);
    expect(headSignal).toBe(deleteSignal);
    expect(completeExpiredUpload).toHaveBeenCalledOnce();
  });

  it('returns provider retry only after the failure settlement commits', async () => {
    const candidate = expiredCleanupCandidate(1);
    const observedSignals: AbortSignal[] = [];
    const blob = blobPlatform({
      delete: vi.fn((
        _pathname: ServerOwnedBlobPathname,
        options?: Readonly<{ signal?: AbortSignal }>,
      ) => new Promise<void>((_resolve, reject) => {
        const signal = options?.signal;
        if (!signal) throw new Error('missing maintenance deadline');
        observedSignals.push(signal);
        signal.addEventListener('abort', () => reject(signal.reason), { once: true });
      })),
      head: vi.fn(async () => null),
    });
    const failExpiredUpload = vi.fn<
      WorkshopImageAssetPersistence<void>['failExpiredUpload']
    >(async (_transaction, record) => Object.freeze({
      status: 'retryable' as const,
      retryAt: record.nextAttemptAt,
    }));
    const service = serviceWith(
      {
        claimExpiredUpload: async () => Object.freeze({
          status: 'claimed' as const,
          cleanup: candidate,
          gcOutboxId: null,
        }),
        failExpiredUpload,
      },
      blob.platform,
      async () => ({ bytes: normalizedBytes, metadata: normalizedMetadata }),
      10,
    );
    const startedAt = performance.now();

    await expect(service.runExpiryCleanup(candidate.uploadIntentId)).resolves.toEqual({
      status: 'retryable',
      retryAt: new Date('2029-01-01T00:01:00.000Z'),
      reason: 'provider_failure',
    });

    expect(performance.now() - startedAt).toBeLessThan(1_000);
    expect(observedSignals).toHaveLength(1);
    expect(observedSignals.every((signal) => signal.aborted)).toBe(true);
    expect(blob.privateStore.head).not.toHaveBeenCalled();
    expect(failExpiredUpload).toHaveBeenCalledWith(undefined, expect.objectContaining({
      failureCode: 'BLOB_DELETE_FAILED',
      failedAt: new Date('2029-01-01T00:00:00.000Z'),
      nextAttemptAt: new Date('2029-01-01T00:01:00.000Z'),
    }));
  });

  it('throws when provider failure or successful deletion cannot be settled', async () => {
    const candidate = expiredCleanupCandidate(1);
    const failedBlob = blobPlatform({
      delete: vi.fn(async () => { throw new Error('provider unavailable'); }),
    });
    const failedService = serviceWith(
      {
        claimExpiredUpload: async () => Object.freeze({
          status: 'claimed' as const,
          cleanup: candidate,
          gcOutboxId: null,
        }),
        failExpiredUpload: async () => null,
      },
      failedBlob.platform,
      async () => ({ bytes: normalizedBytes, metadata: normalizedMetadata }),
    );
    await expect(failedService.runExpiryCleanup(candidate.uploadIntentId))
      .rejects.toThrow('provider unavailable');

    const deletedBlob = blobPlatform();
    const deletedService = serviceWith(
      {
        claimExpiredUpload: async () => Object.freeze({
          status: 'claimed' as const,
          cleanup: candidate,
          gcOutboxId: null,
        }),
        completeExpiredUpload: async () => null,
      },
      deletedBlob.platform,
      async () => ({ bytes: normalizedBytes, metadata: normalizedMetadata }),
    );
    await expect(deletedService.runExpiryCleanup(candidate.uploadIntentId))
      .rejects.toThrow('settlement is uncertain');
  });

  it('runs GC only for the claimed database pathname and exposes continuation time', async () => {
    const retryAt = new Date('2029-01-01T01:00:00.000Z');
    const cleanup = Object.freeze({
      privateObjectId: claim.privateObjectId,
      leaseId: claim.leaseId,
      pathname: canonicalPathname,
      state: 'abandoning' as const,
      deleteAttemptCount: 1,
      pendingDeleteAt: new Date('2029-01-01T00:00:00.000Z'),
      reconcileUntilAt: new Date('2029-01-01T00:30:00.000Z'),
    });
    const blob = blobPlatform();
    const service = serviceWith(
      {
        claimPrivateImageGc: async () => Object.freeze({
          status: 'claimed' as const,
          cleanup,
        }),
        completePrivateImageGc: async () => Object.freeze({
          status: 'retryable' as const,
          retryAt,
        }),
      },
      blob.platform,
      async () => ({ bytes: normalizedBytes, metadata: normalizedMetadata }),
    );

    await expect(service.runGcCleanup(cleanup.privateObjectId)).resolves.toEqual({
      status: 'retryable',
      retryAt,
      reason: 'continuation',
    });
    expect(blob.privateStore.delete).toHaveBeenCalledWith(
      canonicalPathname,
      { signal: expect.any(AbortSignal) },
    );
  });
});
