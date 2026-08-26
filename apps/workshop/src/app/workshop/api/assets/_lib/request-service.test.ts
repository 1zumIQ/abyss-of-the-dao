import { describe, expect, it, vi } from 'vitest';

import {
  WorkshopImageError,
  type AttachNormalizedImageCommandV1,
} from '@/modules/assets/domain';
import {
  createWorkshopImageAttachmentOperations,
} from '@/modules/assets/server/attachment-operations';
import {
  createWorkshopImagePreviewOperations,
} from '@/modules/assets/server/preview-operations';
import {
  createWorkshopImageUploadOperations,
  WorkshopImageRequestProtocolError,
} from '@/modules/assets/server/upload-operations';
import type { WorkshopActor } from '@/modules/identity/domain';
import type {
  WorkshopReadOnlyRequestIdentity,
  WorkshopRequestIdentity,
} from '@/modules/identity/server/request-actor';
import type {
  ServerOwnedBlobPathname,
  WorkshopBlobReadPlatformPort,
  WorkshopPrivateBlobStorePort,
} from '@/platform/blob';

const actor: WorkshopActor = {
  profileId: '01890d57-02d8-7cc1-98a1-123456789abc',
  publisherId: `pub_v1_${'a'.repeat(32)}`,
  status: 'active',
  roles: [],
};
const transaction = Object.freeze({ kind: 'identity-transaction' });
const uploadIntentId = '01890d57-02d8-7cc1-98a1-123456789abd';
const replayUploadIntentId = '01890d57-02d8-7cc1-98a1-123456789abe';
const privateObjectId = '01890d57-02d8-7cc1-98a1-123456789abf';
const draftId = '019b1022-8a8e-7a86-96e8-3d458ac37f01';
const assetId = 'asset_019b1022-8a8e-7a86-96e8-3d458ac37f02';
const clientRequestId = '019b1022-8a8e-7a86-96e8-3d458ac37f03';
const expiryOutboxId = '019b1022-8a8e-7a86-96e8-3d458ac37f04';
const pathname = `quarantine/${uploadIntentId}/source` as ServerOwnedBlobPathname;
const replayPathname = `quarantine/${replayUploadIntentId}/source` as ServerOwnedBlobPathname;
const uploadCallbackUrl =
  'https://daoyuan.example/workshop/api/internal/blob/upload-completed';
const environment = Object.freeze({ DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true' });
const request = new Request('https://daoyuan.example/workshop/api/assets/uploads', {
  method: 'POST',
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
    async withExistingActor(_request, callback) {
      return {
        actor,
        created: false,
        lookupKeyRotated: false,
        result: await callback(actor, transaction),
      };
    },
  };
}

function privateStoreWith(
  overrides: Partial<WorkshopPrivateBlobStorePort> = {},
): WorkshopPrivateBlobStorePort {
  const unused = async (): Promise<never> => {
    throw new Error('Unexpected private Blob operation');
  };
  return {
    access: 'private',
    get: unused,
    head: unused,
    put: unused,
    delete: unused,
    handleUpload: unused,
    issueUploadGrant: unused,
    ...overrides,
  };
}

function uploadOperations(
  persistence: Parameters<typeof createWorkshopImageUploadOperations<typeof transaction>>[0][
    'persistence'
  ],
  privateStore: WorkshopPrivateBlobStorePort,
  generateId: () => string = () => uploadIntentId,
) {
  return createWorkshopImageUploadOperations({
    persistence,
    requestIdentity: mutationIdentity(),
    privateStore,
    environment: 'preview',
    uploadCallbackUrl,
    runTransaction: operation => operation(transaction),
    generateId,
    now: () => new Date('2026-08-13T12:00:00.000Z'),
  });
}

function persistedIntent(overrides: Readonly<Record<string, unknown>> = {}) {
  return {
    uploadIntentId,
    privateObjectId,
    ownerProfileId: actor.profileId,
    packageRecordId: '019b1022-8a8e-7a86-96e8-3d458ac37f05',
    draftId,
    environment: 'preview' as const,
    quarantinePathname: pathname,
    declaredByteLength: 128,
    reservedBytes: 128,
    uploadTokenExpiresAt: new Date('2026-08-13T12:10:00.000Z'),
    expiresAt: new Date('2026-08-13T17:00:00.000Z'),
    ...overrides,
  };
}

describe('Workshop image asset request service', () => {
  it('runs attach mutations with only the session-derived actor', async () => {
    const attachImage = vi.fn(async (_tx, _record) => ({
      ok: true as const,
      value: {
        attachment: { draftId, assetId, revision: 2 },
        gcOutboxId: null,
      },
    }));
    const operations = createWorkshopImageAttachmentOperations({
      persistence: { attachImage, cancelUpload: vi.fn() },
      requestIdentity: mutationIdentity(),
      environment: 'preview',
      generateId: () => expiryOutboxId,
    });
    const command: AttachNormalizedImageCommandV1 = {
      schemaVersion: 1,
      data: {
        draftId,
        uploadIntentId,
        expectedRevision: 2,
        operation: { kind: 'replace', assetId },
      },
    };

    await operations.attachImage(request, command, environment);

    expect(attachImage).toHaveBeenCalledWith(transaction, expect.objectContaining({
      actor,
      draftId,
      uploadIntentId,
      expectedRevision: 2,
    }));
  });

  it('constructs and validates the upload grant before reserving quota', async () => {
    const events: string[] = [];
    const issueUploadGrant = vi.fn(async () => {
      events.push('grant');
      return { type: 'blob.generate-client-token' as const, clientToken: 'grant' };
    });
    const beginUpload = vi.fn(async (_tx, record) => {
      events.push('reservation');
      return {
        ok: true as const,
        value: {
          intent: persistedIntent({
            uploadIntentId: record.uploadIntentId,
            privateObjectId: record.privateObjectId,
            quarantinePathname: record.quarantinePathname,
            declaredByteLength: record.declaredByteLength,
            reservedBytes: record.reservedBytes,
            uploadTokenExpiresAt: record.uploadTokenExpiresAt,
            expiresAt: record.expiresAt,
          }),
          expiryOutboxId,
        },
      };
    });
    const ids = [uploadIntentId, privateObjectId, expiryOutboxId];
    const operations = uploadOperations({
      beginUpload,
      authorizeUpload: vi.fn(),
      getUploadCallbackDescriptor: vi.fn(),
      recordUploadCallback: vi.fn(),
    }, privateStoreWith({ issueUploadGrant }), () => ids.shift()!);

    await expect(operations.beginUpload(request, {
      schemaVersion: 1,
      data: {
        draftId,
        clientRequestId,
        declaredByteLength: 128,
        declaredMediaType: 'image/png',
      },
    }, environment)).resolves.toMatchObject({ data: { uploadGrant: 'grant' } });
    expect(events).toEqual(['grant', 'reservation']);
  });

  it('does not open a reservation transaction when grant construction fails', async () => {
    const beginUpload = vi.fn();
    const ids = [uploadIntentId, privateObjectId, expiryOutboxId];
    const operations = uploadOperations({
      beginUpload,
      authorizeUpload: vi.fn(),
      getUploadCallbackDescriptor: vi.fn(),
      recordUploadCallback: vi.fn(),
    }, privateStoreWith({
      issueUploadGrant: vi.fn(async () => {
        throw new Error('provider unavailable');
      }),
    }), () => ids.shift()!);

    await expect(operations.beginUpload(request, {
      schemaVersion: 1,
      data: {
        draftId,
        clientRequestId,
        declaredByteLength: 128,
        declaredMediaType: 'image/png',
      },
    }, environment)).rejects.toThrow('provider unavailable');
    expect(beginUpload).not.toHaveBeenCalled();
  });

  it('reissues a grant for the persisted intent when an idempotent replay wins', async () => {
    const issueUploadGrant = vi.fn(async () => ({
      type: 'blob.generate-client-token' as const,
      clientToken: `grant-${issueUploadGrant.mock.calls.length}`,
    }));
    const ids = [uploadIntentId, privateObjectId, expiryOutboxId];
    const operations = uploadOperations({
      beginUpload: vi.fn(async () => ({
        ok: true as const,
        value: {
          intent: persistedIntent({
            uploadIntentId: replayUploadIntentId,
            quarantinePathname: replayPathname,
          }),
          expiryOutboxId: null,
        },
      })),
      authorizeUpload: vi.fn(),
      getUploadCallbackDescriptor: vi.fn(),
      recordUploadCallback: vi.fn(),
    }, privateStoreWith({ issueUploadGrant }), () => ids.shift()!);

    const response = await operations.beginUpload(request, {
      schemaVersion: 1,
      data: {
        draftId,
        clientRequestId,
        declaredByteLength: 128,
        declaredMediaType: 'image/png',
      },
    }, environment);

    expect(issueUploadGrant).toHaveBeenCalledTimes(2);
    expect(response.data).toMatchObject({
      uploadIntentId: replayUploadIntentId,
      serverChosenUploadPathname: replayPathname,
      uploadGrant: 'grant-2',
    });
  });

  it('binds a single-part token to the actor, exact path and intent', async () => {
    const authorizeUpload = vi.fn(async () => ({
      ok: true as const,
      value: persistedIntent(),
    }));
    const handleUpload = vi.fn(async (input) => {
      const policy = await input.authorize(pathname, uploadIntentId, false);
      expect(policy).toMatchObject({ pathname, tokenPayload: uploadIntentId });
      return { type: 'blob.generate-client-token' as const, clientToken: 'token' };
    });
    const operations = uploadOperations({
      beginUpload: vi.fn(),
      authorizeUpload,
      getUploadCallbackDescriptor: vi.fn(),
      recordUploadCallback: vi.fn(),
    }, privateStoreWith({ handleUpload }));

    await expect(operations.generateUploadToken(request, {}, environment)).resolves.toEqual({
      type: 'blob.generate-client-token',
      clientToken: 'token',
    });
    expect(authorizeUpload).toHaveBeenCalledWith(transaction, expect.objectContaining({
      actor,
      uploadIntentId,
      requestedPathname: pathname,
    }));
  });

  it('rejects multipart uploads before authorization', async () => {
    const authorizeUpload = vi.fn();
    const operations = uploadOperations({
      beginUpload: vi.fn(),
      authorizeUpload,
      getUploadCallbackDescriptor: vi.fn(),
      recordUploadCallback: vi.fn(),
    }, privateStoreWith({
      handleUpload: async input => {
        await input.authorize(pathname, uploadIntentId, true);
        return { type: 'blob.generate-client-token', clientToken: 'unreachable' };
      },
    }));

    await expect(operations.generateUploadToken(request, {}, environment))
      .rejects.toBeInstanceOf(WorkshopImageRequestProtocolError);
    expect(authorizeUpload).not.toHaveBeenCalled();
  });

  it('completes a verified provider callback without reading user identity', async () => {
    const identity = mutationIdentity();
    const recordUploadCallback = vi.fn(async () => ({ ok: true as const, value: undefined }));
    const operations = createWorkshopImageUploadOperations({
      persistence: {
        beginUpload: vi.fn(),
        authorizeUpload: vi.fn(),
        getUploadCallbackDescriptor: vi.fn(async () => ({
          ok: true as const,
          value: {
            ...persistedIntent(),
            state: 'reserved' as const,
            uploadedByteLength: null,
            uploadedContentType: null,
            uploadedEtag: null,
            rawReconciledAt: null,
          },
        })),
        recordUploadCallback,
      },
      requestIdentity: identity,
      privateStore: privateStoreWith({
        head: vi.fn(async () => ({
          pathname,
          url: 'https://blob.example/source',
          contentType: 'image/png',
          contentDisposition: 'inline',
          cacheControl: 'private, no-store',
          etag: 'source-etag',
          size: 128,
          uploadedAt: new Date(0),
        })),
        handleUpload: async input => {
          await input.completed?.({
            blob: {
              pathname,
              url: 'https://blob.example/source',
              contentType: 'image/png',
              contentDisposition: 'inline',
              etag: 'source-etag',
            },
            tokenPayload: uploadIntentId,
          }, { signal: request.signal });
          return { type: 'blob.upload-completed', response: 'ok' };
        },
      }),
      environment: 'preview',
      uploadCallbackUrl,
      runTransaction: operation => operation(transaction),
    });

    await expect(operations.completeUpload(request, {})).resolves.toEqual({
      type: 'blob.upload-completed',
      response: 'ok',
    });
    expect(identity.readActor).not.toHaveBeenCalled();
    expect(recordUploadCallback).toHaveBeenCalledOnce();
  });

  it('does not open private storage when there is no existing Workshop profile', async () => {
    const get = vi.fn();
    const readIdentity: WorkshopReadOnlyRequestIdentity<typeof transaction> = {
      readActor: vi.fn(async () => null),
      withReadOnlyActor: vi.fn(async () => null),
    };
    const blobPlatform = {
      environment: 'preview',
      publicStore: { access: 'public', get: vi.fn() },
      privateStore: { access: 'private', get },
    } as unknown as WorkshopBlobReadPlatformPort;
    const operations = createWorkshopImagePreviewOperations({
      persistence: {
        getPreviewDescriptor: vi.fn(),
        getDraftAssetPreviewDescriptor: vi.fn(),
      },
      requestIdentity: readIdentity,
      blobPlatform,
    });

    await expect(operations.getPrivatePreview(request, {
      schemaVersion: 1,
      data: { privateObjectId },
    }, environment)).rejects.toEqual(expect.objectContaining({
      code: 'PRIVATE_IMAGE_NOT_FOUND',
    } satisfies Partial<WorkshopImageError>));
    expect(get).not.toHaveBeenCalled();
  });
});
