import { describe, expect, it, jest } from '@jest/globals';

import {
  WorkshopImageError,
  normalizedImageUploadSchemaV1,
  type AttachedNormalizedImageV1,
  type BegunImageUploadV1,
  type NormalizedImageUploadV1,
} from '@/modules/assets/domain';
import type { WorkshopImageAssetRequestService } from '@/modules/assets/server';

import { createWorkshopAssetHttpHandlers } from './handlers';

const draftId = '01890d57-02d8-7cc1-98a1-123456789abc';
const uploadIntentId = '01890d57-02d8-7cc1-98a1-123456789abd';
const clientRequestId = '01890d57-02d8-7cc1-98a1-123456789abe';
const privateObjectId = '01890d57-02d8-7cc1-98a1-123456789abf';
const environment = Object.freeze({ DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true' });

const begun: BegunImageUploadV1 = {
  schemaVersion: 1,
  data: {
    uploadIntentId,
    serverChosenUploadPathname: `quarantine/${uploadIntentId}/source`,
    status: 'reserved',
    expiresAt: '2030-01-01T00:00:00.000Z',
    maximumSizeInBytes: 1_024,
    allowedMediaTypes: ['image/jpeg', 'image/png', 'image/webp'],
  },
};

const normalized: NormalizedImageUploadV1 = {
  schemaVersion: 1,
  data: {
    uploadIntentId,
    status: 'ready',
    normalizerVersion: 'sharp-static-webp-v1',
    mimeType: 'image/webp',
    width: 32,
    height: 24,
    byteLength: 12,
  },
};

const attached: AttachedNormalizedImageV1 = {
  schemaVersion: 1,
  data: {
    draftId,
    assetId: `asset_${privateObjectId}`,
    revision: 1,
    status: 'attached',
  },
};

function requestWith(body: unknown, pathname = '/workshop/api/assets/upload-intents') {
  return new Request(`https://daoyuan.example${pathname}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify(body),
  });
}

function serviceWith(
  overrides: Partial<WorkshopImageAssetRequestService> = {},
): WorkshopImageAssetRequestService {
  const unused = async (): Promise<never> => {
    throw new Error('Unexpected Workshop asset request operation');
  };
  return {
    beginUpload: unused,
    handleUpload: unused,
    normalizeUpload: unused,
    attachImage: unused,
    getPreview: unused,
    ...overrides,
  };
}

describe('Workshop asset HTTP handlers', () => {
  it('fails closed before resolving runtime services when the zone is disabled', async () => {
    const getRequestService = jest.fn<() => WorkshopImageAssetRequestService>();
    const handlers = createWorkshopAssetHttpHandlers({
      getRequestService,
      environment: { DAOYUAN_WORKSHOP_ZONE_ENABLED: 'TRUE' },
    });

    const response = await handlers.beginUpload(requestWith({}));

    expect(response.status).toBe(404);
    expect(getRequestService).not.toHaveBeenCalled();
    await expect(response.json()).resolves.toEqual({
      schemaVersion: 1,
      data: {
        code: 'NOT_FOUND',
        message: 'The requested Workshop asset endpoint does not exist',
      },
    });
  });

  it('accepts only the strict V1 begin command and validates the V1 response', async () => {
    const beginUpload = jest.fn<WorkshopImageAssetRequestService['beginUpload']>(
      async () => begun,
    );
    const handlers = createWorkshopAssetHttpHandlers({
      getRequestService: () => serviceWith({ beginUpload }),
      environment,
    });
    const command = {
      schemaVersion: 1,
      data: { draftId, clientRequestId, declaredByteLength: 1_024 },
    };
    const request = requestWith(command);

    const response = await handlers.beginUpload(request);

    expect(response.status).toBe(201);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    await expect(response.json()).resolves.toEqual(begun);
    expect(beginUpload).toHaveBeenCalledWith(request, command, environment);

    const invalid = await handlers.beginUpload(requestWith({
      ...command,
      attackerChosenPathname: 'some-other-store/private.webp',
    }));
    expect(invalid.status).toBe(400);

    const withQuery = await handlers.beginUpload(requestWith(
      command,
      '/workshop/api/assets/upload-intents?unsafe=1',
    ));
    expect(withQuery.status).toBe(400);
    expect(beginUpload).toHaveBeenCalledTimes(1);
  });

  it('does not consume the SDK request while decoding its bounded JSON protocol body', async () => {
    const sdkBody = {
      payload: {
        multipart: false,
        clientPayload: uploadIntentId,
        pathname: `quarantine/${uploadIntentId}/source`,
      },
      type: 'blob.generate-client-token' as const,
    };
    const handleUpload = jest.fn<WorkshopImageAssetRequestService['handleUpload']>(
      async (request, body) => {
        expect(request.bodyUsed).toBe(false);
        expect(body).toEqual(sdkBody);
        expect(JSON.stringify(body)).toBe(JSON.stringify(sdkBody));
        return { type: 'blob.generate-client-token', clientToken: 'short-lived-client-token' };
      },
    );
    const handlers = createWorkshopAssetHttpHandlers({
      getRequestService: () => serviceWith({ handleUpload }),
      environment,
    });

    const response = await handlers.handleUpload(requestWith(
      sdkBody,
      '/workshop/api/assets/uploads',
    ));

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      type: 'blob.generate-client-token',
      clientToken: 'short-lived-client-token',
    });
  });

  it('rejects malformed SDK upload events before resolving the request service', async () => {
    const handleUpload = jest.fn<WorkshopImageAssetRequestService['handleUpload']>();
    const handlers = createWorkshopAssetHttpHandlers({
      getRequestService: () => serviceWith({ handleUpload }),
      environment,
    });

    const response = await handlers.handleUpload(requestWith({
      type: 'blob.generate-client-token',
      payload: {
        pathname: `quarantine/${uploadIntentId}/source`,
        clientPayload: uploadIntentId,
      },
    }, '/workshop/api/assets/uploads'));

    expect(response.status).toBe(400);
    expect(handleUpload).not.toHaveBeenCalled();
  });

  it('binds normalize and attach commands to the exact URL upload intent', async () => {
    const normalizeUpload = jest.fn<WorkshopImageAssetRequestService['normalizeUpload']>(
      async () => normalized,
    );
    const attachImage = jest.fn<WorkshopImageAssetRequestService['attachImage']>(
      async () => attached,
    );
    const handlers = createWorkshopAssetHttpHandlers({
      getRequestService: () => serviceWith({ normalizeUpload, attachImage }),
      environment,
    });
    const params = Promise.resolve({ uploadIntentId });

    const normalizeResponse = await handlers.normalizeUpload(requestWith({
      schemaVersion: 1,
      data: { uploadIntentId },
    }), params);
    expect(normalizeResponse.status).toBe(200);
    const normalizedBody = normalizedImageUploadSchemaV1.parse(
      await normalizeResponse.json(),
    );
    expect(normalizedBody).toEqual(normalized);
    // A ready upload is not a preview capability; attach creates the draft-bound reference first.
    expect(normalizedBody).not.toHaveProperty('data.privateObjectId');
    expect(normalizedBody).not.toHaveProperty('data.previewUrl');

    const mismatched = await handlers.attachImage(requestWith({
      schemaVersion: 1,
      data: {
        draftId,
        uploadIntentId: clientRequestId,
        expectedRevision: 0,
        operation: { kind: 'create', label: 'Portrait', path: 'assets/portrait.webp' },
      },
    }), params);
    expect(mismatched.status).toBe(400);
    expect(attachImage).not.toHaveBeenCalled();

    const extraParameter = await handlers.normalizeUpload(requestWith({
      schemaVersion: 1,
      data: { uploadIntentId },
    }), Promise.resolve({ uploadIntentId, unexpected: 'value' }));
    expect(extraParameter.status).toBe(404);
    expect(normalizeUpload).toHaveBeenCalledTimes(1);
  });

  it('streams authorized private bytes without redirecting or exposing storage metadata', async () => {
    const bytes = new Uint8Array([82, 73, 70, 70]);
    const getPreview = jest.fn<WorkshopImageAssetRequestService['getPreview']>(async () => ({
      stream: new Blob([bytes]).stream(),
      metadata: { size: bytes.byteLength, etag: 'preview-etag' },
    }));
    const handlers = createWorkshopAssetHttpHandlers({
      getRequestService: () => serviceWith({ getPreview }),
      environment,
    });
    const request = new Request(
      `https://daoyuan.example/workshop/api/assets/private/${privateObjectId}`,
    );

    const response = await handlers.getPrivatePreview(
      request,
      Promise.resolve({ privateObjectId }),
    );

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('image/webp');
    expect(response.headers.get('content-length')).toBe(String(bytes.byteLength));
    expect(response.headers.get('etag')).toBe('"preview-etag"');
    expect(response.headers.get('location')).toBeNull();
    expect([...new Uint8Array(await response.arrayBuffer())]).toEqual([...bytes]);
    expect([...response.headers.keys()]).not.toContain('x-blob-pathname');
  });

  it('quotes strong HTTP ETags and rejects an unsafe provider ETag', async () => {
    let cancelled = false;
    const getPreview = jest.fn<WorkshopImageAssetRequestService['getPreview']>(async () => ({
      stream: new ReadableStream<Uint8Array>({
        cancel() {
          cancelled = true;
        },
      }),
      metadata: { size: 1, etag: '"already-quoted"' },
    }));
    const handlers = createWorkshopAssetHttpHandlers({
      getRequestService: () => serviceWith({ getPreview }),
      environment,
    });

    const response = await handlers.getPrivatePreview(
      new Request(`https://daoyuan.example/workshop/api/assets/private/${privateObjectId}`),
      Promise.resolve({ privateObjectId }),
    );

    expect(response.status).toBe(503);
    expect(response.headers.get('etag')).toBeNull();
    expect(cancelled).toBe(true);
  });

  it('maps domain failures to stable no-store envelopes without returning error details', async () => {
    const beginUpload = jest.fn<WorkshopImageAssetRequestService['beginUpload']>(async () => {
      throw new WorkshopImageError(
        'UPLOAD_INTENT_NOT_FOUND',
        'private pathname: quarantine/secret; token: secret',
      );
    });
    const handlers = createWorkshopAssetHttpHandlers({
      getRequestService: () => serviceWith({ beginUpload }),
      environment,
    });

    const response = await handlers.beginUpload(requestWith({
      schemaVersion: 1,
      data: { draftId, clientRequestId, declaredByteLength: 1_024 },
    }));

    expect(response.status).toBe(404);
    await expect(response.text()).resolves.not.toContain('secret');
  });
});
