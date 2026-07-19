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
const assetId = `asset_${privateObjectId}`;
const publicSiteOrigin = 'https://daoyuan.example';
const environment = Object.freeze({
  DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true',
  PUBLIC_SITE_ORIGIN: publicSiteOrigin,
});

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

function requestWith(
  body: unknown,
  pathname = '/workshop/api/assets/upload-intents',
  headers: Readonly<Record<string, string>> = {},
) {
  return new Request(`https://daoyuan.example${pathname}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      Origin: publicSiteOrigin,
      'Sec-Fetch-Site': 'same-origin',
      ...headers,
    },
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
    getDraftAssetPreview: unused,
    ...overrides,
  };
}

async function expectExactJsonResponse(response: Response, value: unknown): Promise<void> {
  const json = JSON.stringify(value);
  expect(response.headers.get('content-type')).toBe('application/json; charset=utf-8');
  expect(response.headers.get('content-length'))
    .toBe(String(new TextEncoder().encode(json).byteLength));
  await expect(response.text()).resolves.toBe(json);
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
    await expectExactJsonResponse(response, {
      schemaVersion: 1,
      data: {
        code: 'NOT_FOUND',
        message: 'The requested Workshop asset endpoint does not exist',
      },
    });
  });

  it('fails closed on invalid origin configuration before query, body, or services', async () => {
    const getRequestService = jest.fn<() => WorkshopImageAssetRequestService>();
    const handlers = createWorkshopAssetHttpHandlers({
      getRequestService,
      environment: {
        DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true',
        PUBLIC_SITE_ORIGIN: `${publicSiteOrigin}/`,
      },
    });
    const request = requestWith(
      {},
      '/workshop/api/assets/upload-intents?unexpected=1',
    );

    const response = await handlers.beginUpload(request);

    expect(response.status).toBe(503);
    expect(request.bodyUsed).toBe(false);
    expect(getRequestService).not.toHaveBeenCalled();
    await expect(response.json()).resolves.toEqual({
      schemaVersion: 1,
      data: {
        code: 'SERVICE_UNAVAILABLE',
        message: 'The Workshop asset service is temporarily unavailable',
      },
    });
  });

  it.each([
    ['cross-origin Origin', { Origin: 'https://attacker.example' }],
    ['cross-site fetch metadata', { 'Sec-Fetch-Site': 'cross-site' }],
  ])('rejects %s before params, query, body, or services', async (_label, headers) => {
    const getRequestService = jest.fn<() => WorkshopImageAssetRequestService>();
    const handlers = createWorkshopAssetHttpHandlers({
      getRequestService,
      environment,
    });
    const request = requestWith(
      {},
      '/workshop/api/assets/upload-intents/not-an-id/normalize?unexpected=1',
      headers,
    );

    const response = await handlers.normalizeUpload(
      request,
      Promise.resolve({ uploadIntentId: 'not-an-id' }),
    );

    expect(response.status).toBe(403);
    expect(request.bodyUsed).toBe(false);
    expect(getRequestService).not.toHaveBeenCalled();
    await expect(response.json()).resolves.toEqual({
      schemaVersion: 1,
      data: {
        code: 'FORBIDDEN',
        message: 'The Workshop asset operation is not permitted',
      },
    });
  });

  it('accepts V1, strips additive command fields, and validates the V1 response', async () => {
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
    await expectExactJsonResponse(response, begun);
    expect(beginUpload).toHaveBeenCalledWith(request, command, environment);

    const additive = await handlers.beginUpload(requestWith({
      ...command,
      attackerChosenPathname: 'some-other-store/private.webp',
    }));
    expect(additive.status).toBe(201);

    const withQuery = await handlers.beginUpload(requestWith(
      command,
      '/workshop/api/assets/upload-intents?unsafe=1',
    ));
    expect(withQuery.status).toBe(400);
    expect(beginUpload).toHaveBeenCalledTimes(2);
    expect(beginUpload.mock.calls[1]?.[1]).toEqual(command);
  });

  it('forwards the validated SDK body after bounded request consumption', async () => {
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
        expect(request.bodyUsed).toBe(true);
        expect(body).toEqual(sdkBody);
        expect(JSON.stringify(body)).toBe(JSON.stringify(sdkBody));
        return { type: 'blob.generate-client-token', clientToken: 'short-lived-client-token' };
      },
    );
    const handlers = createWorkshopAssetHttpHandlers({
      getRequestService: () => serviceWith({ handleUpload }),
      environment: { DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true' },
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

  it('serves the unified authorized Draft asset preview without storage identifiers', async () => {
    const getDraftAssetPreview = jest.fn<
      WorkshopImageAssetRequestService['getDraftAssetPreview']
    >(async () => ({
      stream: new Blob([new Uint8Array([1, 2, 3])]).stream(),
      metadata: { size: 3, etag: 'asset-etag' },
    }));
    const handlers = createWorkshopAssetHttpHandlers({
      getRequestService: () => serviceWith({ getDraftAssetPreview }),
      environment,
    });
    const request = new Request(
      `${publicSiteOrigin}/workshop/api/drafts/${draftId}/assets/${assetId}/preview`,
    );

    const response = await handlers.getDraftAssetPreview(
      request,
      Promise.resolve({ draftId, assetId }),
    );

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(response.headers.get('content-security-policy')).toBe("default-src 'none'; sandbox");
    expect(response.headers.get('cross-origin-resource-policy')).toBe('same-origin');
    expect(response.headers.get('content-type')).toBe('image/webp');
    expect(response.headers.get('content-length')).toBe('3');
    expect(response.headers.get('etag')).toBe('"asset-etag"');
    expect(getDraftAssetPreview).toHaveBeenCalledWith(
      request,
      { schemaVersion: 1, data: { draftId, assetId } },
      environment,
    );
    const serializedHeaders = JSON.stringify(Object.fromEntries(response.headers));
    expect(serializedHeaders).not.toContain(privateObjectId);
    expect(serializedHeaders).not.toContain('pathname');
    expect(serializedHeaders).not.toContain('sha256');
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
