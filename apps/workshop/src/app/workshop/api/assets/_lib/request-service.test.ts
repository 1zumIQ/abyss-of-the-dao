import { describe, expect, it, vi } from 'vitest';

import { WORKSHOP_RAW_IMAGE_MAX_BYTES } from '@/modules/assets/domain';
import type { WorkshopActor } from '@/modules/identity/domain';
import type { WorkshopRequestIdentity } from '@/modules/identity/server';
import {
  createWorkshopImageAssetRequestService,
  type WorkshopImageAssetService,
} from '@/modules/assets/server';
import type {
  ServerOwnedBlobPathname,
  WorkshopClientUploadRequest,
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
const draftId = '019b1022-8a8e-7a86-96e8-3d458ac37f01';
const assetId = 'asset_019b1022-8a8e-7a86-96e8-3d458ac37f02';
const pathname = `quarantine/${uploadIntentId}/source` as ServerOwnedBlobPathname;
const uploadCallbackUrl =
  'https://daoyuan.example/workshop/api/internal/blob/upload-completed';
const declaredByteLength = 1_787_736;
const request = new Request('https://daoyuan.example/workshop/api/assets/uploads', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: '{}',
});
const environment = Object.freeze({ DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true' });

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

function requestIdentity(existing = true): WorkshopRequestIdentity<typeof transaction> {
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
      if (!existing) return null;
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
  handleUpload: (input: WorkshopClientUploadRequest) => Promise<
    | Readonly<{ type: 'blob.generate-client-token'; clientToken: string }>
    | Readonly<{ type: 'blob.upload-completed'; response: 'ok' }>
  >,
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
    handleUpload,
    issueUploadGrant,
  };
}

describe('Workshop image asset request service', () => {
  it('runs begin and attach mutations with only the session-derived actor', async () => {
    const beginUpload = vi.fn<
      WorkshopImageAssetService<typeof transaction>['beginUpload']
    >(async () => ({ ...begunResponse, expiryOutboxId: null }));
    const attachImage = vi.fn<
      WorkshopImageAssetService<typeof transaction>['attachImage']
    >(async () => ({
      schemaVersion: 2,
      data: { draftId, assetId, revision: 2, status: 'attached' },
      gcOutboxId: null,
    }));
    const service = createWorkshopImageAssetRequestService(
      requestIdentity(),
      { beginUpload, attachImage } as never,
      privateStoreWith(async () => {
        throw new Error('Unexpected upload protocol');
      }),
      { uploadCallbackUrl },
    );
    const beginCommand = {
      schemaVersion: 2,
      data: {
        draftId,
        clientRequestId: '019b1022-8a8e-7a86-96e8-3d458ac37f05',
        declaredByteLength: 10,
        purpose: 'asset',
      },
    };
    const attachCommand = { schemaVersion: 2, data: { expectedRevision: 2 } };

    await service.beginUpload(request, beginCommand, environment);
    await service.attachImage(request, attachCommand, environment);

    expect(beginUpload).toHaveBeenCalledWith(actor, transaction, beginCommand);
    expect(attachImage).toHaveBeenCalledWith(actor, transaction, attachCommand);
  });

  it('constructs and validates a new upload grant before reserving quota', async () => {
    const response = begunResponse;
    const policy = {
      pathname,
      allowedContentTypes: ['image/jpeg', 'image/png', 'image/webp'],
      maximumSizeInBytes: declaredByteLength,
      validUntil: 601_000,
      tokenPayload: uploadIntentId,
      callbackUrl: uploadCallbackUrl,
    } as const;
    const prepared = {
      sourceMediaType: 'image/jpeg',
      record: { uploadIntentId },
      reservation: { response, uploadPolicy: policy },
    };
    const prepareUpload = vi.fn(() => prepared as never);
    const reserveUpload = vi.fn(async () => ({
      intent: { uploadIntentId },
      expiryOutboxId: null,
    }) as never);
    const projectUploadReservation = vi.fn(() => {
      throw new Error('New uploads must reuse the prevalidated reservation');
    });
    const issueUploadGrant = vi.fn<WorkshopPrivateBlobStorePort['issueUploadGrant']>(
      async ({ uploadPolicy, contentType }) => {
        expect(uploadPolicy).toBe(policy);
        expect(contentType).toBe('image/jpeg');
        return { type: 'blob.generate-client-token', clientToken: 'opaque-client-token' };
      },
    );
    const service = createWorkshopImageAssetRequestService(
      requestIdentity(),
      { prepareUpload, projectUploadReservation, reserveUpload } as never,
      privateStoreWith(async () => {
        throw new Error('Unexpected compatibility upload protocol');
      }, issueUploadGrant),
      { uploadCallbackUrl, now: () => 1_000 },
    );

    await expect(service.beginUpload(request, {
      schemaVersion: 2,
      data: {
        draftId: '019b1022-8a8e-7a86-96e8-3d458ac37f01',
        clientRequestId: '019b1022-8a8e-7a86-96e8-3d458ac37f05',
        declaredByteLength,
        declaredMediaType: 'image/jpeg',
        purpose: 'asset',
      },
    }, environment)).resolves.toEqual({
      ...response,
      data: { ...response.data, uploadGrant: 'opaque-client-token' },
    });
    expect(issueUploadGrant.mock.invocationCallOrder[0]).toBeLessThan(
      reserveUpload.mock.invocationCallOrder[0]!,
    );
    expect(reserveUpload).toHaveBeenCalledWith(actor, transaction, prepared);
    expect(projectUploadReservation).not.toHaveBeenCalled();
  });

  it('does not open a reservation transaction when upload grant construction fails', async () => {
    const prepareUpload = vi.fn(() => ({
      sourceMediaType: 'image/png',
      reservation: {
        response: {
          schemaVersion: 2,
          data: {
            uploadIntentId,
            serverChosenUploadPathname: pathname,
            status: 'reserved',
            expiresAt: '2026-08-13T12:00:00.000Z',
            maximumSizeInBytes: WORKSHOP_RAW_IMAGE_MAX_BYTES,
            allowedMediaTypes: ['image/jpeg', 'image/png', 'image/webp'],
          },
        },
        uploadPolicy: {
          pathname,
          allowedContentTypes: ['image/jpeg', 'image/png', 'image/webp'],
          maximumSizeInBytes: declaredByteLength,
          validUntil: Date.now() + 60_000,
          tokenPayload: uploadIntentId,
          callbackUrl: uploadCallbackUrl,
        },
      },
    }) as never);
    const reserveUpload = vi.fn();
    const identity = requestIdentity();
    const withMutationActor = vi.spyOn(identity, 'withMutationActor');
    const service = createWorkshopImageAssetRequestService(
      identity,
      { prepareUpload, reserveUpload } as never,
      privateStoreWith(async () => {
        throw new Error('Unexpected compatibility upload protocol');
      }, async () => {
        throw new Error('presign failed');
      }),
      { uploadCallbackUrl },
    );

    await expect(service.beginUpload(request, {
      schemaVersion: 2,
      data: {
        draftId: '019b1022-8a8e-7a86-96e8-3d458ac37f01',
        clientRequestId: '019b1022-8a8e-7a86-96e8-3d458ac37f05',
        declaredByteLength,
        declaredMediaType: 'image/png',
        purpose: 'asset',
      },
    }, environment)).rejects.toThrow('presign failed');
    expect(withMutationActor).not.toHaveBeenCalled();
    expect(reserveUpload).not.toHaveBeenCalled();
  });

  it('does not open a reservation transaction when the precommit response is invalid', async () => {
    const prepareUpload = vi.fn(() => ({
      sourceMediaType: 'image/png',
      record: { uploadIntentId },
      reservation: {
        response: {
          schemaVersion: 2,
          data: {
            uploadIntentId,
            serverChosenUploadPathname: pathname,
            status: 'reserved',
            expiresAt: 'invalid-date',
            maximumSizeInBytes: WORKSHOP_RAW_IMAGE_MAX_BYTES,
            allowedMediaTypes: ['image/jpeg', 'image/png', 'image/webp'],
          },
        },
        uploadPolicy: {
          pathname,
          allowedContentTypes: ['image/jpeg', 'image/png', 'image/webp'],
          maximumSizeInBytes: declaredByteLength,
          validUntil: Date.now() + 60_000,
          tokenPayload: uploadIntentId,
          callbackUrl: uploadCallbackUrl,
        },
      },
    }) as never);
    const reserveUpload = vi.fn();
    const projectUploadReservation = vi.fn();
    const identity = requestIdentity();
    const withMutationActor = vi.spyOn(identity, 'withMutationActor');
    const service = createWorkshopImageAssetRequestService(
      identity,
      { prepareUpload, projectUploadReservation, reserveUpload } as never,
      privateStoreWith(async () => {
        throw new Error('Unexpected compatibility upload protocol');
      }, async () => ({
        type: 'blob.generate-client-token',
        clientToken: 'opaque-client-token',
      })),
      { uploadCallbackUrl },
    );

    await expect(service.beginUpload(request, {
      schemaVersion: 2,
      data: {
        draftId: '019b1022-8a8e-7a86-96e8-3d458ac37f01',
        clientRequestId: '019b1022-8a8e-7a86-96e8-3d458ac37f05',
        declaredByteLength,
        declaredMediaType: 'image/png',
        purpose: 'asset',
      },
    }, environment)).rejects.toThrow();
    expect(withMutationActor).not.toHaveBeenCalled();
    expect(reserveUpload).not.toHaveBeenCalled();
    expect(projectUploadReservation).not.toHaveBeenCalled();
  });

  it('reissues a grant for the persisted intent when an idempotent replay wins', async () => {
    const replayIntentId = '019b1022-8a8e-7a86-96e8-3d458ac37f06';
    const replayPathname = `quarantine/${replayIntentId}/source` as ServerOwnedBlobPathname;
    const reservation = (
      intentId: string,
      uploadPathname: ServerOwnedBlobPathname,
      validUntil: number,
    ) => ({
      response: {
        schemaVersion: 2 as const,
        data: {
          uploadIntentId: intentId,
          serverChosenUploadPathname: uploadPathname,
          status: 'reserved' as const,
          expiresAt: '2026-08-13T12:00:00.000Z',
          maximumSizeInBytes: WORKSHOP_RAW_IMAGE_MAX_BYTES,
          allowedMediaTypes: ['image/jpeg', 'image/png', 'image/webp'] as const,
        },
      },
      uploadPolicy: {
        pathname: uploadPathname,
        allowedContentTypes: ['image/jpeg', 'image/png', 'image/webp'],
        maximumSizeInBytes: declaredByteLength,
        validUntil,
        tokenPayload: intentId,
        callbackUrl: uploadCallbackUrl,
      },
    });
    const candidate = reservation(uploadIntentId, pathname, 601_000);
    const replay = reservation(replayIntentId, replayPathname, 600_000);
    const prepared = {
      sourceMediaType: 'image/webp',
      record: { uploadIntentId },
      reservation: candidate,
    };
    const reserveUpload = vi.fn(async () => ({
      intent: { uploadIntentId: replayIntentId },
      expiryOutboxId: null,
    }) as never);
    const projectUploadReservation = vi.fn(() => replay as never);
    const issueUploadGrant = vi.fn<WorkshopPrivateBlobStorePort['issueUploadGrant']>(
      async ({ uploadPolicy }) => ({
        type: 'blob.generate-client-token',
        clientToken: `grant:${uploadPolicy.tokenPayload}`,
      }),
    );
    const service = createWorkshopImageAssetRequestService(
      requestIdentity(),
      {
        prepareUpload: () => prepared as never,
        projectUploadReservation,
        reserveUpload,
      } as never,
      privateStoreWith(async () => {
        throw new Error('Unexpected compatibility upload protocol');
      }, issueUploadGrant),
      { uploadCallbackUrl, now: () => 1_000 },
    );

    await expect(service.beginUpload(request, {
      schemaVersion: 2,
      data: {
        draftId: '019b1022-8a8e-7a86-96e8-3d458ac37f01',
        clientRequestId: '019b1022-8a8e-7a86-96e8-3d458ac37f05',
        declaredByteLength,
        declaredMediaType: 'image/webp',
        purpose: 'asset',
      },
    }, environment)).resolves.toMatchObject({
      data: {
        uploadIntentId: replayIntentId,
        serverChosenUploadPathname: replayPathname,
        uploadGrant: `grant:${replayIntentId}`,
      },
    });
    expect(issueUploadGrant).toHaveBeenCalledTimes(2);
    expect(reserveUpload).toHaveBeenCalledOnce();
    expect(projectUploadReservation).toHaveBeenCalledOnce();
    expect(reserveUpload.mock.invocationCallOrder[0]).toBeLessThan(
      projectUploadReservation.mock.invocationCallOrder[0]!,
    );
  });

  it('binds a short-lived single-part token to the actor, exact path and intent', async () => {
    const authorizeUpload = vi.fn<
      WorkshopImageAssetService<typeof transaction>['authorizeUpload']
    >(async () => ({
      pathname,
      allowedContentTypes: ['image/jpeg', 'image/png', 'image/webp'],
      maximumSizeInBytes: declaredByteLength,
      validUntil: 601_000,
      tokenPayload: uploadIntentId,
      callbackUrl: uploadCallbackUrl,
    }));
    const handleUpload = vi.fn(async (input: WorkshopClientUploadRequest) => {
      const policy = await input.authorize(pathname, uploadIntentId, false);
      expect(policy.maximumSizeInBytes).toBe(declaredByteLength);
      return {
        type: 'blob.generate-client-token' as const,
        clientToken: 'opaque-client-token',
      };
    });
    const service = createWorkshopImageAssetRequestService(
      requestIdentity(),
      { authorizeUpload } as never,
      privateStoreWith(handleUpload),
      { uploadCallbackUrl, now: () => 1_000 },
    );

    await expect(
      service.generateUploadToken(request, { type: 'sdk-body' }, environment),
    ).resolves.toEqual({
      type: 'blob.generate-client-token',
      clientToken: 'opaque-client-token',
    });
    expect(authorizeUpload).toHaveBeenCalledWith(actor, transaction, {
      requestedPathname: pathname,
      uploadIntentId,
    });
  });

  it('completes a verified provider callback without reading user identity', async () => {
    const identity = requestIdentity();
    const withMutationActor = vi.spyOn(identity, 'withMutationActor');
    const recordUploadCallback = vi.fn<
      WorkshopImageAssetService<typeof transaction>['recordUploadCallback']
    >(async () => undefined);
    const handleUpload = vi.fn(async (input: WorkshopClientUploadRequest) => {
      await input.completed({
        blob: {
          pathname,
          url: 'https://private-store.example/quarantine/source',
          contentType: 'image/jpeg',
          contentDisposition: 'inline',
          etag: 'untrusted-callback-etag',
        },
        tokenPayload: uploadIntentId,
      });
      return { type: 'blob.upload-completed' as const, response: 'ok' as const };
    });
    const service = createWorkshopImageAssetRequestService(
      identity,
      { recordUploadCallback } as never,
      privateStoreWith(handleUpload),
      { uploadCallbackUrl },
    );
    const callbackRequest = new Request(uploadCallbackUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    });

    await expect(
      service.completeUpload(callbackRequest, { type: 'sdk-body' }),
    ).resolves.toEqual({
      type: 'blob.upload-completed',
      response: 'ok',
    });
    expect(withMutationActor).not.toHaveBeenCalled();
    expect(recordUploadCallback).toHaveBeenCalledWith({ uploadIntentId });
    expect(recordUploadCallback).not.toHaveBeenCalledWith(expect.objectContaining({
      pathname,
      url: 'https://private-store.example/quarantine/source',
      etag: 'untrusted-callback-etag',
    }));
  });

  it('rejects multipart uploads and invalid server policies before issuing a token', async () => {
    const authorizeUpload = vi.fn<
      WorkshopImageAssetService<typeof transaction>['authorizeUpload']
    >(async () => ({
      pathname,
      allowedContentTypes: ['image/jpeg', 'image/png', 'image/webp'],
      maximumSizeInBytes: WORKSHOP_RAW_IMAGE_MAX_BYTES,
      validUntil: 601_000,
      tokenPayload: uploadIntentId,
      callbackUrl:
        'https://attacker.example/workshop/api/internal/blob/upload-completed',
    }));
    const multipartStore = privateStoreWith(async (input) => {
      await input.authorize(pathname, uploadIntentId, true);
      return { type: 'blob.generate-client-token', clientToken: 'never' };
    });
    const service = createWorkshopImageAssetRequestService(
      requestIdentity(),
      { authorizeUpload } as never,
      multipartStore,
      { uploadCallbackUrl, now: () => 1_000 },
    );

    await expect(
      service.generateUploadToken(request, {}, environment),
    ).rejects.toEqual(
      expect.objectContaining({
        boundary: 'request',
      }),
    );
    expect(authorizeUpload).not.toHaveBeenCalled();

    const policyStore = privateStoreWith(async (input) => {
      await input.authorize(pathname, uploadIntentId, false);
      return { type: 'blob.generate-client-token', clientToken: 'never' };
    });
    const policyService = createWorkshopImageAssetRequestService(
      requestIdentity(),
      { authorizeUpload } as never,
      policyStore,
      { uploadCallbackUrl, now: () => 1_000 },
    );
    await expect(
      policyService.generateUploadToken(request, {}, environment),
    ).rejects.toEqual(
      expect.objectContaining({
        boundary: 'policy',
      }),
    );
  });

  it.each([
    0,
    1.5,
    WORKSHOP_RAW_IMAGE_MAX_BYTES + 1,
  ])('rejects an invalid client upload size limit of %i bytes', async (
    maximumSizeInBytes,
  ) => {
    const authorizeUpload = vi.fn<
      WorkshopImageAssetService<typeof transaction>['authorizeUpload']
    >(async () => ({
      pathname,
      allowedContentTypes: ['image/jpeg', 'image/png', 'image/webp'],
      maximumSizeInBytes,
      validUntil: 601_000,
      tokenPayload: uploadIntentId,
      callbackUrl: uploadCallbackUrl,
    }));
    const policyStore = privateStoreWith(async (input) => {
      await input.authorize(pathname, uploadIntentId, false);
      return { type: 'blob.generate-client-token', clientToken: 'never' };
    });
    const service = createWorkshopImageAssetRequestService(
      requestIdentity(),
      { authorizeUpload } as never,
      policyStore,
      { uploadCallbackUrl, now: () => 1_000 },
    );

    await expect(
      service.generateUploadToken(request, {}, environment),
    ).rejects.toEqual(
      expect.objectContaining({ boundary: 'policy' }),
    );
  });

  it('ends the identity transaction before image normalization or Blob preview reads', async () => {
    const order: string[] = [];
    const identity: WorkshopRequestIdentity<typeof transaction> = {
      readActor: vi.fn(async () => actor),
      async withMutationActor(_request, mutation) {
        const decision = await mutation(actor, transaction);
        order.push('normalization-transaction-ended');
        if (decision.status === 'rollback') throw decision.error;
        return { actor, created: false, lookupKeyRotated: false, result: decision.value };
      },
      async withExistingActor(_request, callback) {
        const result = await callback(actor, transaction);
        order.push('preview-transaction-ended');
        return { actor, created: false, lookupKeyRotated: false, result };
      },
    };
    let normalizationClaimCount = 0;
    const claimNormalization = vi.fn<
      WorkshopImageAssetService<typeof transaction>['claimNormalization']
    >(async () => {
      order.push('normalization-claimed');
      normalizationClaimCount += 1;
      if (normalizationClaimCount === 1) {
        return {
          kind: 'reserved',
          uploadIntentId,
          environment: 'preview',
          quarantinePathname: pathname,
          declaredByteLength: 1,
        };
      }
      return { kind: 'claimed', leaseId: 'claim' } as never;
    });
    const reconcileReservedUpload = vi.fn<
      WorkshopImageAssetService<typeof transaction>['reconcileReservedUpload']
    >(async () => {
      order.push('upload-reconciled');
    });
    const completeNormalization = vi.fn<
      WorkshopImageAssetService<typeof transaction>['completeNormalization']
    >(async () => {
      order.push('normalization-completed');
      return { schemaVersion: 1, data: { status: 'ready' } } as never;
    });
    const getPreviewDescriptor = vi.fn(async () => {
      order.push('preview-authorized');
      return { privateObjectId: 'descriptor' };
    });
    const openPreview = vi.fn<WorkshopImageAssetService<typeof transaction>['openPreview']>(
      async () => {
        order.push('preview-opened');
        return {
          stream: new Blob([new Uint8Array([1])]).stream(),
          metadata: { size: 1, etag: 'etag' },
        };
      },
    );
    const service = createWorkshopImageAssetRequestService(
      identity,
      {
        claimNormalization,
        reconcileReservedUpload,
        completeNormalization,
        getPreviewDescriptor,
        openPreview,
      } as never,
      privateStoreWith(async () => {
        throw new Error('Unexpected upload protocol');
      }),
      { uploadCallbackUrl },
    );

    await service.normalizeUpload(request, { schemaVersion: 2 }, environment);
    await service.getPreview(request, { schemaVersion: 1 }, environment);

    expect(order).toEqual([
      'normalization-claimed',
      'normalization-transaction-ended',
      'upload-reconciled',
      'normalization-claimed',
      'normalization-transaction-ended',
      'normalization-completed',
      'preview-authorized',
      'preview-transaction-ended',
      'preview-opened',
    ]);
    expect(completeNormalization.mock.calls[0]?.[1]).toEqual({
      signal: request.signal,
    });
    expect(reconcileReservedUpload.mock.calls[0]?.[0]).toMatchObject({
      kind: 'reserved',
      uploadIntentId,
      quarantinePathname: pathname,
    });
    expect(reconcileReservedUpload.mock.calls[0]?.[1]).toEqual({
      signal: request.signal,
    });
    expect(openPreview).toHaveBeenCalledTimes(1);
    expect(openPreview.mock.calls[0]?.[0]).toMatchObject({
      privateObjectId: 'descriptor',
    });
    expect(openPreview.mock.calls[0]?.[1]).toEqual({ signal: request.signal });
  });

  it('does not open private storage when there is no existing Workshop profile', async () => {
    const openPreview = vi.fn(async () => {
      throw new Error('Unexpected private image read');
    });
    const openDraftAssetPreview = vi.fn(async () => {
      throw new Error('Unexpected Draft asset read');
    });
    const service = createWorkshopImageAssetRequestService(
      requestIdentity(false),
      { openPreview, openDraftAssetPreview } as never,
      privateStoreWith(async () => {
        throw new Error('Unexpected upload protocol');
      }),
      { uploadCallbackUrl },
    );

    await expect(service.getPreview(request, { schemaVersion: 1 }, environment)).rejects.toEqual(
      expect.objectContaining({ code: 'PRIVATE_IMAGE_NOT_FOUND' }),
    );
    expect(openPreview).not.toHaveBeenCalled();
    await expect(service.getDraftAssetPreview(
      request,
      {
        schemaVersion: 1,
        data: { draftId: actor.profileId, assetId: `asset_${actor.profileId}` },
      },
      environment,
    )).rejects.toEqual(expect.objectContaining({ code: 'ASSET_NOT_FOUND' }));
    expect(openDraftAssetPreview).not.toHaveBeenCalled();
  });
});
