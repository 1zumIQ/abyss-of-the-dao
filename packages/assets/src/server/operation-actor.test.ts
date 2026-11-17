import { describe, expect, it, vi } from 'vitest';

import {
  WorkshopImageError,
  type AttachNormalizedImageCommandV1,
} from '@daoyuan/domain/assets';
import {
  createWorkshopImageAttachmentOperations,
} from './attachment-operations';
import {
  createWorkshopImagePreviewOperations,
} from './preview-operations';
import {
  createWorkshopImageUploadOperations,
} from './upload-operations';
import type { WorkshopActor } from '@daoyuan/workshop-governance/identity/domain';
import type {
  WorkshopRequestIdentity,
} from '@daoyuan/workshop-governance/identity/server/request-actor';
import type {
  WorkshopReadOnlyRequestIdentity,
} from '@daoyuan/workshop-governance/identity/server/read-only-identity';
import type {
  WorkshopBlobReadPlatformPort,
} from '@daoyuan/blob/workshop';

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
const environment = Object.freeze({ DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true' });
const request = new Request('https://daoyuan.example/workshop/api/assets/upload-intents', {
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

function uploadOperations(
  persistence: Parameters<typeof createWorkshopImageUploadOperations<typeof transaction>>[0][
    'persistence'
  ],
  generateId: () => string = () => uploadIntentId,
) {
  return createWorkshopImageUploadOperations({
    persistence,
    requestIdentity: mutationIdentity(),
    environment: 'preview',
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
    declaredByteLength: 128,
    declaredMediaType: 'image/png' as const,
    reservedBytes: 8 * 1024 * 1024 + 128,
    uploadDeadlineAt: new Date('2026-08-13T12:03:00.000Z'),
    ...overrides,
  };
}

describe('Workshop image asset operations', () => {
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

  it('projects the persisted idempotent reservation without provider capabilities', async () => {
    const ids = [uploadIntentId, privateObjectId, expiryOutboxId];
    const beginUpload = vi.fn(async () => ({
      ok: true as const,
      value: {
        intent: persistedIntent({ uploadIntentId: replayUploadIntentId }),
        expiryOutboxId: null,
      },
    }));
    const operations = uploadOperations(
      { beginUpload },
      () => ids.shift()!,
    );

    const response = await operations.beginUpload(request, {
      schemaVersion: 1,
      data: {
        draftId,
        clientRequestId,
        declaredByteLength: 128,
        declaredMediaType: 'image/png',
      },
    }, environment);

    expect(beginUpload).toHaveBeenCalledWith(transaction, expect.objectContaining({
      actor,
      declaredByteLength: 128,
      declaredMediaType: 'image/png',
      uploadDeadlineAt: new Date('2026-08-13T12:03:00.000Z'),
    }));
    expect(response).toEqual({
      schemaVersion: 1,
      data: {
        uploadIntentId: replayUploadIntentId,
        status: 'reserved',
        uploadDeadlineAt: '2026-08-13T12:03:00.000Z',
        maximumSizeInBytes: 10 * 1024 * 1024,
        allowedMediaTypes: ['image/jpeg', 'image/png', 'image/webp'],
      },
    });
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
