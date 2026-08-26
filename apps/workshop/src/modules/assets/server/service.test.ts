import { createHash } from 'node:crypto';

import { describe, expect, it, vi } from 'vitest';

import {
  WORKSHOP_IMAGE_NORMALIZER_VERSION,
  WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE,
  WorkshopImageError,
  type NormalizedPrivateImageMetadataV1,
} from '@/modules/assets/domain';
import type { WorkshopActor } from '@/modules/identity/domain';
import type {
  WorkshopReadOnlyRequestIdentity,
  WorkshopRequestIdentity,
} from '@/modules/identity/server/request-actor';
import {
  buildPrivateImageBlobPathname,
  type ServerOwnedBlobPathname,
  type WorkshopBlobReadPlatformPort,
  type WorkshopBlobStorePort,
} from '@/platform/blob';

import {
  createWorkshopImageAssetMaintenanceOperations,
} from './maintenance-operations';
import {
  createWorkshopImageNormalizationOperations,
} from './normalization-operations';
import type {
  NormalizeImageClaim,
  PersistedPrivateImageObject,
  ReservedImageClaim,
  WorkshopImageNormalizationPersistence,
} from './persistence';
import { createWorkshopImagePreviewOperations } from './preview-operations';

const actor: WorkshopActor = {
  profileId: '019b1022-8a8e-7a86-96e8-3d458ac37203',
  publisherId: `pub_v1_${'a'.repeat(32)}`,
  status: 'active',
  roles: [],
};
const transaction = Object.freeze({ kind: 'asset-operation-test' });
const claim: NormalizeImageClaim = Object.freeze({
  kind: 'claimed',
  uploadIntentId: '019b1022-8a8e-7a86-96e8-3d458ac37201',
  leaseId: '019b1022-8a8e-7a86-96e8-3d458ac37202',
  ownerProfileId: actor.profileId,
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
const reservedClaim: ReservedImageClaim = Object.freeze({
  kind: 'reserved',
  uploadIntentId: claim.uploadIntentId,
  environment: claim.environment,
  quarantinePathname: claim.quarantinePathname,
  declaredByteLength: claim.declaredByteLength,
});
const request = new Request('https://workshop.example/workshop/api/assets/normalize', {
  method: 'POST',
});
const normalizeCommand = Object.freeze({
  schemaVersion: 1 as const,
  data: { uploadIntentId: claim.uploadIntentId },
});
const normalizedBytes = Buffer.from([2]);
const normalizedSha256 = createHash('sha256').update(normalizedBytes).digest('hex');
const normalizedMetadata: NormalizedPrivateImageMetadataV1 = Object.freeze({
  normalizerVersion: WORKSHOP_IMAGE_NORMALIZER_VERSION,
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
  sha256: normalizedSha256,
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

function mutationIdentity(): WorkshopRequestIdentity<typeof transaction> {
  return {
    readActor: vi.fn(async () => actor),
    async withMutationActor(_request, mutation) {
      const decision = await mutation(actor, transaction);
      if (decision.status === 'rollback') throw decision.error;
      return {
        actor,
        created: false,
        lookupKeyRotated: false,
        result: decision.value,
      };
    },
    async withExistingActor() {
      throw new Error('Unexpected existing actor path');
    },
  };
}

function rawRead() {
  return {
    metadata: {
      pathname: claim.quarantinePathname,
      url: 'https://private.example/source',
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
}

function normalizationHarness(overrides: Readonly<{
  persistence?: Partial<WorkshopImageNormalizationPersistence<typeof transaction>>;
  privateStore?: Partial<WorkshopBlobStorePort<'private'>>;
  normalizeImage?: Parameters<typeof createWorkshopImageNormalizationOperations<
    typeof transaction
  >>[0]['normalizeImage'];
  deferCleanupOutbox?: (outboxId: string) => void;
}> = {}) {
  const persistence: WorkshopImageNormalizationPersistence<typeof transaction> = {
    recordUploadCallback: vi.fn(async () => ({ ok: true, value: undefined } as const)),
    claimNormalization: vi.fn(async () => ({ ok: true, value: claim } as const)),
    planNormalizedImage: vi.fn(async () => ({ ok: true, value: plannedObject } as const)),
    renewNormalizationLease: vi.fn(async () => ({ ok: true, value: undefined } as const)),
    releaseNormalization: vi.fn(async () => undefined),
    finalizeNormalization: vi.fn(async () => ({
      ok: true,
      value: { metadata: normalizedMetadata, gcOutboxId: null },
    } as const)),
    failNormalization: vi.fn(async () => ({
      ok: true,
      value: { gcOutboxId: null },
    } as const)),
    ...overrides.persistence,
  };
  const privateStore: WorkshopBlobStorePort<'private'> = {
    access: 'private',
    get: vi.fn(async () => rawRead()),
    head: vi.fn(async () => null),
    put: vi.fn(async () => ({
      pathname: canonicalPathname,
      url: 'https://private.example/canonical',
      contentType: WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE,
      contentDisposition: 'inline',
      etag: 'canonical-etag',
      verifiedSha256: normalizedSha256,
    })),
    delete: vi.fn(async () => undefined),
    ...overrides.privateStore,
  };
  return {
    persistence,
    privateStore,
    operations: createWorkshopImageNormalizationOperations({
      persistence,
      requestIdentity: mutationIdentity(),
      blobPlatform: { environment: 'preview', privateStore },
      runTransaction: operation => operation(transaction),
      normalizeImage: overrides.normalizeImage ?? (async () => ({
        bytes: normalizedBytes,
        metadata: normalizedMetadata,
      })),
      generateId: () => '019b1022-8a8e-7a86-96e8-3d458ac37209',
      now: () => new Date('2029-01-01T00:00:00.000Z'),
      deferCleanupOutbox: overrides.deferCleanupOutbox,
    }),
  };
}

describe('Workshop reserved upload reconciliation', () => {
  it('confirms the server-owned quarantine object before advancing normalization', async () => {
    const claimNormalization = vi.fn()
      .mockResolvedValueOnce({ ok: true, value: reservedClaim } as const)
      .mockResolvedValueOnce({ ok: true, value: claim } as const);
    const recordUploadCallback = vi.fn(async () => ({
      ok: true,
      value: undefined,
    } as const));
    const head = vi.fn()
      .mockResolvedValueOnce({
        pathname: claim.quarantinePathname,
        url: 'https://private.example/source',
        contentType: 'image/png',
        contentDisposition: 'inline',
        cacheControl: 'private, no-store',
        etag: 'source-etag',
        size: 1,
        uploadedAt: new Date(0),
      })
      .mockResolvedValueOnce(null);
    const harness = normalizationHarness({
      persistence: { claimNormalization, recordUploadCallback },
      privateStore: { head },
    });

    await expect(harness.operations.normalizeUpload(request, normalizeCommand))
      .resolves.toMatchObject({ data: { uploadIntentId: claim.uploadIntentId, status: 'ready' } });
    expect(recordUploadCallback).toHaveBeenCalledWith(transaction, {
      environment: 'preview',
      uploadIntentId: claim.uploadIntentId,
      metadata: {
        pathname: claim.quarantinePathname,
        byteLength: 1,
        contentType: 'image/png',
        etag: 'source-etag',
      },
      uploadedAt: new Date('2029-01-01T00:00:00.000Z'),
    });
  });

  it('rejects quarantine metadata drift before normalization starts', async () => {
    const harness = normalizationHarness({
      persistence: {
        claimNormalization: vi.fn(async () => ({
          ok: true,
          value: reservedClaim,
        } as const)),
      },
      privateStore: {
        head: vi.fn(async () => ({
          pathname: claim.quarantinePathname,
          url: 'https://private.example/source',
          contentType: 'image/png',
          contentDisposition: 'inline',
          cacheControl: 'private, no-store',
          etag: 'source-etag',
          size: 2,
          uploadedAt: new Date(0),
        })),
      },
    });

    await expect(harness.operations.normalizeUpload(request, normalizeCommand))
      .rejects.toMatchObject({ code: 'UPLOAD_DECLARED_SIZE_MISMATCH' });
  });
});

describe('Workshop image normalization lease fencing', () => {
  it('finalizes an attested canonical write without a provider readback', async () => {
    const get = vi.fn(async () => rawRead());
    const harness = normalizationHarness({ privateStore: { get } });

    await expect(harness.operations.normalizeUpload(request, normalizeCommand))
      .resolves.toMatchObject({ data: { status: 'ready', mimeType: 'image/webp' } });
    expect(harness.privateStore.put).toHaveBeenCalledOnce();
    expect(get).toHaveBeenCalledOnce();
    expect(harness.persistence.finalizeNormalization).toHaveBeenCalledOnce();
  });

  it('does not start a canonical PUT after lease renewal loses ownership', async () => {
    const harness = normalizationHarness({
      persistence: {
        renewNormalizationLease: vi.fn(async () => ({
          ok: false,
          code: 'UPLOAD_INTENT_STATE_CONFLICT',
        } as const)),
      },
    });

    await expect(harness.operations.normalizeUpload(request, normalizeCommand))
      .rejects.toMatchObject({ code: 'UPLOAD_INTENT_STATE_CONFLICT' });
    expect(harness.privateStore.put).not.toHaveBeenCalled();
    expect(harness.persistence.releaseNormalization).toHaveBeenCalledOnce();
  });

  it('records deterministic failure and defers only its committed cleanup handoff', async () => {
    const gcOutboxId = '019b1022-8a8e-7a86-96e8-3d458ac37210';
    const deferCleanupOutbox = vi.fn();
    const harness = normalizationHarness({
      normalizeImage: async () => {
        throw new WorkshopImageError('SOURCE_DECODE_FAILED', 'bad source');
      },
      persistence: {
        failNormalization: vi.fn(async () => ({
          ok: true,
          value: { gcOutboxId },
        } as const)),
      },
      deferCleanupOutbox,
    });

    await expect(harness.operations.normalizeUpload(request, normalizeCommand))
      .rejects.toMatchObject({ code: 'SOURCE_DECODE_FAILED' });
    expect(harness.persistence.failNormalization).toHaveBeenCalledOnce();
    expect(harness.persistence.releaseNormalization).not.toHaveBeenCalled();
    expect(deferCleanupOutbox).toHaveBeenCalledWith(gcOutboxId);
    expect(harness.privateStore.delete).not.toHaveBeenCalled();
  });
});

function readIdentity(): WorkshopReadOnlyRequestIdentity<typeof transaction> {
  return {
    readActor: vi.fn(async () => actor),
    async withReadOnlyActor(_request, callback) {
      return { actor, result: await callback(actor, transaction) };
    },
  };
}

function blobRead(
  pathname: ServerOwnedBlobPathname,
  bytes: Uint8Array,
  contentType: string,
  etag: string,
) {
  return {
    metadata: {
      pathname,
      url: 'https://blob.example/image',
      contentType,
      contentDisposition: 'inline',
      cacheControl: 'private, no-store',
      etag,
      size: bytes.byteLength,
      uploadedAt: new Date(0),
    },
    stream: new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(bytes);
        controller.close();
      },
    }),
  };
}

describe('Workshop image preview streaming', () => {
  it('buffers and verifies the complete private image before exposing a new stream', async () => {
    const bytes = Uint8Array.from([1, 2, 3]);
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    const pathname = 'private/packages/p/drafts/d/image.webp' as ServerOwnedBlobPathname;
    const privateGet = vi.fn(async () => blobRead(pathname, bytes, 'image/webp', 'etag'));
    const operations = createWorkshopImagePreviewOperations({
      persistence: {
        getPreviewDescriptor: vi.fn(async () => ({
          ok: true,
          value: {
            privateObjectId: claim.privateObjectId,
            pathname,
            blobId: `sha256:${sha256}`,
            sha256,
            mimeType: 'image/webp',
            width: 1,
            height: 1,
            byteLength: bytes.byteLength,
            etag: 'etag',
          },
        } as const)),
        getDraftAssetPreviewDescriptor: vi.fn(),
      },
      requestIdentity: readIdentity(),
      blobPlatform: {
        environment: 'preview',
        publicStore: { access: 'public', get: vi.fn() },
        privateStore: { access: 'private', get: privateGet },
      } as unknown as WorkshopBlobReadPlatformPort,
    });

    const preview = await operations.getPrivatePreview(request, {
      schemaVersion: 1,
      data: { privateObjectId: claim.privateObjectId },
    });
    const reader = preview.stream.getReader();
    const firstChunk = await reader.read();
    expect(firstChunk.done).toBe(false);
    expect(Uint8Array.from(firstChunk.value ?? [])).toEqual(bytes);
  });

  it('opens inherited Draft assets only from the public store', async () => {
    const bytes = Uint8Array.from([4, 5, 6]);
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    const pathname = 'registry/releases/p/asset.webp' as ServerOwnedBlobPathname;
    const publicGet = vi.fn(async () => blobRead(pathname, bytes, 'image/webp', 'public-etag'));
    const privateGet = vi.fn();
    const operations = createWorkshopImagePreviewOperations({
      persistence: {
        getPreviewDescriptor: vi.fn(),
        getDraftAssetPreviewDescriptor: vi.fn(async () => ({
          ok: true,
          value: {
            store: 'public',
            pathname,
            blobId: `sha256:${sha256}`,
            sha256,
            mimeType: 'image/webp',
            width: 1,
            height: 1,
            byteLength: bytes.byteLength,
            etag: 'public-etag',
          },
        } as const)),
      },
      requestIdentity: readIdentity(),
      blobPlatform: {
        environment: 'preview',
        publicStore: { access: 'public', get: publicGet },
        privateStore: { access: 'private', get: privateGet },
      } as unknown as WorkshopBlobReadPlatformPort,
    });

    await operations.getDraftAssetPreview(request, {
      schemaVersion: 1,
      data: { draftId: claim.draftId, assetId: `asset_${claim.privateObjectId}` },
    });
    expect(publicGet).toHaveBeenCalledOnce();
    expect(privateGet).not.toHaveBeenCalled();
  });

  it('rejects same-length tampering before exposing a response stream', async () => {
    const expected = Uint8Array.from([1, 2, 3]);
    const tampered = Uint8Array.from([3, 2, 1]);
    const sha256 = createHash('sha256').update(expected).digest('hex');
    const pathname = 'private/packages/p/drafts/d/image.webp' as ServerOwnedBlobPathname;
    const operations = createWorkshopImagePreviewOperations({
      persistence: {
        getPreviewDescriptor: vi.fn(async () => ({
          ok: true,
          value: {
            privateObjectId: claim.privateObjectId,
            pathname,
            blobId: `sha256:${sha256}`,
            sha256,
            mimeType: 'image/webp',
            width: 1,
            height: 1,
            byteLength: expected.byteLength,
            etag: 'etag',
          },
        } as const)),
        getDraftAssetPreviewDescriptor: vi.fn(),
      },
      requestIdentity: readIdentity(),
      blobPlatform: {
        environment: 'preview',
        publicStore: { access: 'public', get: vi.fn() },
        privateStore: {
          access: 'private',
          get: vi.fn(async () => blobRead(pathname, tampered, 'image/webp', 'etag')),
        },
      } as unknown as WorkshopBlobReadPlatformPort,
    });

    await expect(operations.getPrivatePreview(request, {
      schemaVersion: 1,
      data: { privateObjectId: claim.privateObjectId },
    })).rejects.toMatchObject({ code: 'PRIVATE_IMAGE_NOT_AVAILABLE' });
  });
});

describe('Workshop image maintenance liveness', () => {
  it('claims one exact upload identity and settles only after delete plus HEAD', async () => {
    const events: string[] = [];
    const pathname = claim.quarantinePathname;
    const privateStore = {
      access: 'private' as const,
      get: vi.fn(),
      head: vi.fn(async () => {
        events.push('head');
        return null;
      }),
      put: vi.fn(),
      delete: vi.fn(async () => {
        events.push('delete');
      }),
    };
    const completeExpiredUpload = vi.fn(async () => {
      events.push('settled');
      return { status: 'completed' as const };
    });
    const operations = createWorkshopImageAssetMaintenanceOperations({
      persistence: {
        claimExpiredUpload: vi.fn(async () => ({
          status: 'claimed' as const,
          cleanup: {
            uploadIntentId: claim.uploadIntentId,
            cleanupLeaseId: claim.leaseId,
            cleanupAttemptCount: 1,
            ownerProfileId: actor.profileId,
            quarantinePathname: pathname,
            privateObject: null,
          },
          gcOutboxId: null,
        })),
        completeExpiredUpload,
        failExpiredUpload: vi.fn(),
        claimPrivateImageGc: vi.fn(),
        completePrivateImageGc: vi.fn(),
        failPrivateImageGc: vi.fn(),
      },
      privateStore,
      environment: 'preview',
      runTransaction: operation => operation(transaction),
      generateId: () => claim.leaseId,
      now: () => new Date('2029-01-01T00:00:00.000Z'),
    });

    await expect(operations.runExpiryCleanup(claim.uploadIntentId)).resolves.toEqual({
      status: 'completed',
    });
    expect(events).toEqual(['delete', 'head', 'settled']);
  });

  it('returns a provider retry only after the failure settlement commits', async () => {
    const retryAt = new Date('2029-01-01T00:01:00.000Z');
    const failExpiredUpload = vi.fn(async () => ({ status: 'retryable' as const, retryAt }));
    const operations = createWorkshopImageAssetMaintenanceOperations({
      persistence: {
        claimExpiredUpload: vi.fn(async () => ({
          status: 'claimed' as const,
          cleanup: {
            uploadIntentId: claim.uploadIntentId,
            cleanupLeaseId: claim.leaseId,
            cleanupAttemptCount: 1,
            ownerProfileId: actor.profileId,
            quarantinePathname: claim.quarantinePathname,
            privateObject: null,
          },
          gcOutboxId: null,
        })),
        completeExpiredUpload: vi.fn(),
        failExpiredUpload,
        claimPrivateImageGc: vi.fn(),
        completePrivateImageGc: vi.fn(),
        failPrivateImageGc: vi.fn(),
      },
      privateStore: {
        access: 'private',
        get: vi.fn(),
        head: vi.fn(),
        put: vi.fn(),
        delete: vi.fn(async () => { throw new Error('provider down'); }),
      },
      environment: 'preview',
      runTransaction: operation => operation(transaction),
      generateId: () => claim.leaseId,
      now: () => new Date('2029-01-01T00:00:00.000Z'),
    });

    await expect(operations.runExpiryCleanup(claim.uploadIntentId)).resolves.toEqual({
      status: 'retryable',
      retryAt,
      reason: 'provider_failure',
    });
    expect(failExpiredUpload).toHaveBeenCalledOnce();
  });

  it('runs GC only for the pathname claimed by persistence', async () => {
    const pathname = canonicalPathname;
    const remove = vi.fn(async () => undefined);
    const operations = createWorkshopImageAssetMaintenanceOperations({
      persistence: {
        claimExpiredUpload: vi.fn(),
        completeExpiredUpload: vi.fn(),
        failExpiredUpload: vi.fn(),
        claimPrivateImageGc: vi.fn(async () => ({
          status: 'claimed' as const,
          cleanup: {
            privateObjectId: claim.privateObjectId,
            leaseId: claim.leaseId,
            pathname,
            state: 'pending_delete' as const,
            deleteAttemptCount: 1,
            pendingDeleteAt: new Date('2028-12-31T00:00:00.000Z'),
            reconcileUntilAt: null,
          },
        })),
        completePrivateImageGc: vi.fn(async () => ({ status: 'completed' as const })),
        failPrivateImageGc: vi.fn(),
      },
      privateStore: {
        access: 'private',
        get: vi.fn(),
        head: vi.fn(async () => null),
        put: vi.fn(),
        delete: remove,
      },
      environment: 'preview',
      runTransaction: operation => operation(transaction),
      generateId: () => claim.leaseId,
      now: () => new Date('2029-01-01T00:00:00.000Z'),
    });

    await expect(operations.runGcCleanup(claim.privateObjectId)).resolves.toEqual({
      status: 'completed',
    });
    expect(remove).toHaveBeenCalledWith(pathname, expect.objectContaining({
      signal: expect.any(AbortSignal),
    }));
  });
});
