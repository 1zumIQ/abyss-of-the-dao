import { describe, expect, it, vi } from 'vitest';

import {
  WORKSHOP_RAW_IMAGE_MAX_BYTES,
  WORKSHOP_SOURCE_IMAGE_MEDIA_TYPES,
} from '@/modules/assets/domain';
import type { WorkshopActor } from '@/modules/identity/domain';
import type { WorkshopRequestIdentity } from '@/modules/identity/server';
import type {
  ServerOwnedBlobPathname,
  WorkshopClientUploadRequest,
  WorkshopPrivateBlobStorePort,
} from '@/platform/blob';

import { createWorkshopImageAssetRequestService } from './request-service';
import type { WorkshopImageAssetService } from './service';

const actor: WorkshopActor = {
  profileId: '019b1022-8a8e-7a86-96e8-3d458ac37f01',
  publisherId: `pub_v1_${'a'.repeat(32)}`,
  status: 'active',
  roles: [],
};
const transaction = Object.freeze({ kind: 'asset-request-test-transaction' });
const draftId = '019b1022-8a8e-7a86-96e8-3d458ac37f02';
const uploadIntentId = '019b1022-8a8e-7a86-96e8-3d458ac37f03';
const privateObjectId = '019b1022-8a8e-7a86-96e8-3d458ac37f04';
const clientRequestId = '019b1022-8a8e-7a86-96e8-3d458ac37f05';
const assetId = 'asset_019b1022-8a8e-7a86-96e8-3d458ac37f06';
const expiryOutboxId = '019b1022-8a8e-7a86-96e8-3d458ac37f07';
const gcOutboxId = '019b1022-8a8e-7a86-96e8-3d458ac37f08';
const pathname = `quarantine/${uploadIntentId}/source` as ServerOwnedBlobPathname;
const uploadCallbackUrl =
  'https://daoyuan.example/workshop/api/internal/blob/upload-completed';
const environment = Object.freeze({ DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true' });
const request = new Request('https://daoyuan.example/workshop/api/assets/uploads', {
  method: 'POST',
});

function requestIdentity(events: string[]): WorkshopRequestIdentity<typeof transaction> {
  return {
    readActor: vi.fn(async () => actor),
    async withMutationActor(_request, mutation) {
      const decision = await mutation(actor, transaction);
      if (decision.status === 'rollback') throw decision.error;
      events.push('committed');
      return {
        actor,
        created: false,
        lookupKeyRotated: false,
        result: decision.value,
      };
    },
    async withExistingActor() {
      throw new Error('Unexpected existing-actor read');
    },
  };
}

function privateStoreWith(
  issueUploadGrant: WorkshopPrivateBlobStorePort['issueUploadGrant'] = async () => {
    throw new Error('Unexpected upload grant');
  },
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
    issueUploadGrant,
    handleUpload: async (_input: WorkshopClientUploadRequest) => {
      throw new Error('Unexpected upload protocol');
    },
  };
}

const begunResponse = Object.freeze({
  schemaVersion: 2 as const,
  data: Object.freeze({
    uploadIntentId,
    serverChosenUploadPathname: pathname,
    status: 'reserved' as const,
    expiresAt: '2026-08-13T12:00:00.000Z',
    maximumSizeInBytes: WORKSHOP_RAW_IMAGE_MAX_BYTES,
    allowedMediaTypes: [
      'image/jpeg',
      'image/png',
      'image/webp',
    ] as ['image/jpeg', 'image/png', 'image/webp'],
  }),
});

describe('Workshop image asset request cleanup handoffs', () => {
  it('defers a callbackless upload expiry only after commit and keeps its ID internal', async () => {
    const events: string[] = [];
    const deferCleanupOutbox = vi.fn((outboxId: string) => {
      events.push(`deferred:${outboxId}`);
    });
    const beginUpload = vi.fn<
      WorkshopImageAssetService<typeof transaction>['beginUpload']
    >(async () => {
      events.push('mutated');
      return { ...begunResponse, expiryOutboxId };
    });
    const service = createWorkshopImageAssetRequestService(
      requestIdentity(events),
      { beginUpload } as never,
      privateStoreWith(),
      { uploadCallbackUrl, deferCleanupOutbox },
    );

    const response = await service.beginUpload(request, {
      schemaVersion: 2,
      data: { draftId, clientRequestId, declaredByteLength: 128, purpose: 'asset' },
    }, environment);

    expect(response).toEqual(begunResponse);
    expect(response).not.toHaveProperty('expiryOutboxId');
    expect(events).toEqual(['mutated', 'committed', `deferred:${expiryOutboxId}`]);
    expect(deferCleanupOutbox).toHaveBeenCalledWith(expiryOutboxId, environment);
  });

  it('defers the exact reserved-upload handoff after commit without changing its grant', async () => {
    const events: string[] = [];
    const prepared = {
      sourceMediaType: 'image/png' as const,
      record: { uploadIntentId },
      reservation: {
        response: begunResponse,
        uploadPolicy: {
          pathname,
          allowedContentTypes: [...WORKSHOP_SOURCE_IMAGE_MEDIA_TYPES],
          maximumSizeInBytes: 128,
          validUntil: 601_000,
          tokenPayload: uploadIntentId,
          callbackUrl: uploadCallbackUrl,
        },
      },
    };
    const deferCleanupOutbox = vi.fn((outboxId: string) => {
      events.push(`deferred:${outboxId}`);
    });
    const reserveUpload = vi.fn<
      WorkshopImageAssetService<typeof transaction>['reserveUpload']
    >(async () => {
      events.push('mutated');
      return {
        intent: {
          uploadIntentId,
          privateObjectId,
        },
        expiryOutboxId,
      } as never;
    });
    const service = createWorkshopImageAssetRequestService(
      requestIdentity(events),
      {
        prepareUpload: () => prepared as never,
        reserveUpload,
        projectUploadReservation: () => {
          throw new Error('A new reservation must retain its prepared grant');
        },
      } as never,
      privateStoreWith(async () => ({
        type: 'blob.generate-client-token',
        clientToken: 'opaque-client-token',
      })),
      { uploadCallbackUrl, now: () => 1_000, deferCleanupOutbox },
    );

    const response = await service.beginUpload(request, {
      schemaVersion: 2,
      data: {
        draftId,
        clientRequestId,
        declaredByteLength: 128,
        declaredMediaType: 'image/png',
        purpose: 'asset',
      },
    }, environment);

    expect(response).toEqual({
      ...begunResponse,
      data: { ...begunResponse.data, uploadGrant: 'opaque-client-token' },
    });
    expect(response).not.toHaveProperty('expiryOutboxId');
    expect(events).toEqual(['mutated', 'committed', `deferred:${expiryOutboxId}`]);
  });

  it('defers replacement GC after commit and strips the server-only handoff ID', async () => {
    const events: string[] = [];
    const deferCleanupOutbox = vi.fn((outboxId: string) => {
      events.push(`deferred:${outboxId}`);
    });
    const attachImage = vi.fn<
      WorkshopImageAssetService<typeof transaction>['attachImage']
    >(async () => {
      events.push('mutated');
      return {
        schemaVersion: 2,
        data: { draftId, assetId, revision: 2, status: 'attached' },
        gcOutboxId,
      };
    });
    const service = createWorkshopImageAssetRequestService(
      requestIdentity(events),
      { attachImage } as never,
      privateStoreWith(),
      { uploadCallbackUrl, deferCleanupOutbox },
    );

    const response = await service.attachImage(request, {
      schemaVersion: 2,
      data: {
        draftId,
        uploadIntentId,
        expectedRevision: 1,
        operation: { kind: 'replace', assetId },
      },
    }, environment);

    expect(response).toEqual({
      schemaVersion: 2,
      data: { draftId, assetId, revision: 2, status: 'attached' },
    });
    expect(response).not.toHaveProperty('gcOutboxId');
    expect(events).toEqual(['mutated', 'committed', `deferred:${gcOutboxId}`]);
    expect(deferCleanupOutbox).toHaveBeenCalledWith(gcOutboxId, environment);
  });
});
