import { describe, expect, it, vi } from 'vitest';

import {
  WorkshopImageError,
  normalizedImageUploadSchemaV1,
  type AttachedNormalizedImageV1,
  type BegunImageUploadV1,
  type CancelledImageUploadV1,
  type NormalizedImageUploadV1,
} from '@/modules/assets/domain';
import type {
  WorkshopImageAttachmentOperations,
} from '@/modules/assets/server/attachment-operations';
import type {
  WorkshopImageNormalizationOperations,
} from '@/modules/assets/server/normalization-operations';
import type {
  WorkshopImagePreviewOperations,
} from '@/modules/assets/server/preview-operations';
import type {
  WorkshopImageUploadOperations,
} from '@/modules/assets/server/upload-operations';
import type { WorkshopHttpFailureReporter } from '@/platform/observability';
import { WorkshopBlobProtocolError } from '@/platform/blob/server/errors';

import {
  createWorkshopAssetAttachmentHttpHandlers,
  createWorkshopAssetNormalizationHttpHandler,
  createWorkshopAssetPreviewHttpHandlers,
  createWorkshopAssetUploadHttpHandlers,
} from './handlers';

type WorkshopImageAssetTestOperations = WorkshopImageUploadOperations
  & WorkshopImageAttachmentOperations
  & WorkshopImageNormalizationOperations
  & Omit<WorkshopImagePreviewOperations, 'getPrivatePreview'>
  & Readonly<{
    getPreview: WorkshopImagePreviewOperations['getPrivatePreview'];
  }>;

type TestHandlerDependencies = Readonly<{
  getRequestService: () => WorkshopImageAssetTestOperations;
  environment: Readonly<Record<string, string | undefined>>;
  reportFailure?: WorkshopHttpFailureReporter;
}>;

function createWorkshopAssetHttpHandlers(dependencies: TestHandlerDependencies) {
  const common = {
    environment: dependencies.environment,
    ...(dependencies.reportFailure === undefined
      ? {}
      : { reportFailure: dependencies.reportFailure }),
  };
  return Object.freeze({
    ...createWorkshopAssetUploadHttpHandlers({
      ...common,
      getOperations: dependencies.getRequestService,
    }),
    ...createWorkshopAssetAttachmentHttpHandlers({
      ...common,
      getOperations: dependencies.getRequestService,
    }),
    normalizeUpload: createWorkshopAssetNormalizationHttpHandler({
      ...common,
      getOperations: dependencies.getRequestService,
    }),
    ...createWorkshopAssetPreviewHttpHandlers({
      ...common,
      getOperations: () => {
        const operations = dependencies.getRequestService();
        return {
          getPrivatePreview: operations.getPreview,
          getDraftAssetPreview: operations.getDraftAssetPreview,
        };
      },
    }),
  });
}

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
    uploadGrant: 'opaque-provider-grant',
  },
};

const normalized: NormalizedImageUploadV1 = {
  schemaVersion: 1,
  data: {
    uploadIntentId,
    status: 'ready',
    normalizerVersion: 'static-lossless-webp-v3',
    mimeType: 'image/webp',
    width: 32,
    height: 24,
    byteLength: 12,
    blurDataURL: 'data:image/webp;base64,AAAA',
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

const cancelled: CancelledImageUploadV1 = {
  schemaVersion: 1,
  data: {
    uploadIntentId,
    status: 'cancellation_requested',
    reservationReleaseAfter: '2030-01-01T00:13:00.000Z',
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
  overrides: Partial<WorkshopImageAssetTestOperations> = {},
): WorkshopImageAssetTestOperations {
  const unused = async (): Promise<never> => {
    throw new Error('Unexpected Workshop asset request operation');
  };
  return {
    beginUpload: unused,
    cancelUpload: unused,
    generateUploadToken: unused,
    completeUpload: unused,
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
    const getRequestService = vi.fn<() => WorkshopImageAssetTestOperations>();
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
    const getRequestService = vi.fn<() => WorkshopImageAssetTestOperations>();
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
    const getRequestService = vi.fn<() => WorkshopImageAssetTestOperations>();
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

  it('accepts current commands, rejects unknown versions, and validates the current response', async () => {
    const beginUpload = vi.fn<WorkshopImageAssetTestOperations['beginUpload']>(
      async () => begun,
    );
    const handlers = createWorkshopAssetHttpHandlers({
      getRequestService: () => serviceWith({ beginUpload }),
      environment,
    });
    const command = {
      schemaVersion: 1,
      data: {
        draftId,
        clientRequestId,
        declaredByteLength: 1_024,
        declaredMediaType: 'image/png',
      },
    };
    const request = requestWith(command);

    const response = await handlers.beginUpload(request);

    expect(response.status).toBe(201);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    await expectExactJsonResponse(response, begun);
    expect(beginUpload).toHaveBeenCalledWith(request, command, environment);

    const unknownVersion = await handlers.beginUpload(requestWith({
      schemaVersion: 2,
      data: {
        draftId,
        clientRequestId,
        declaredByteLength: 1_024,
        declaredMediaType: 'image/png',
      },
    }));
    expect(unknownVersion.status).toBe(400);
    expect(beginUpload).toHaveBeenCalledOnce();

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
    expect(beginUpload.mock.calls[1]?.[1]).toEqual({
      schemaVersion: 1,
      data: command.data,
    });
  });

  it('forwards only the validated token event after bounded request consumption', async () => {
    const sdkBody = {
      payload: {
        multipart: false,
        clientPayload: uploadIntentId,
        pathname: `quarantine/${uploadIntentId}/source`,
      },
      type: 'blob.generate-client-token' as const,
    };
    const generateUploadToken = vi.fn<
      WorkshopImageAssetTestOperations['generateUploadToken']
    >(
      async (request, body) => {
        expect(request.bodyUsed).toBe(true);
        expect(body).toEqual(sdkBody);
        expect(JSON.stringify(body)).toBe(JSON.stringify(sdkBody));
        return { type: 'blob.generate-client-token', clientToken: 'short-lived-client-token' };
      },
    );
    const handlers = createWorkshopAssetHttpHandlers({
      getRequestService: () => serviceWith({ generateUploadToken }),
      environment: { DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true' },
    });

    const response = await handlers.generateUploadToken(requestWith(
      sdkBody,
      '/workshop/api/assets/uploads',
    ));

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      type: 'blob.generate-client-token',
      clientToken: 'short-lived-client-token',
    });
  });

  it('reports the final upload-token failure outcome without changing its public response', async () => {
    const failure = new WorkshopBlobProtocolError('policy');
    const reportFailure = vi.fn();
    const handlers = createWorkshopAssetHttpHandlers({
      getRequestService: () => serviceWith({
        generateUploadToken: async () => {
          throw failure;
        },
      }),
      environment: { DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true' },
      reportFailure,
    });

    const request = requestWith({
      type: 'blob.generate-client-token',
      payload: {
        pathname: `quarantine/${uploadIntentId}/source`,
        clientPayload: uploadIntentId,
        multipart: false,
      },
    }, '/workshop/api/assets/uploads');
    const response = await handlers.generateUploadToken(request);

    expect(response.status).toBe(503);
    await expectExactJsonResponse(response, {
      schemaVersion: 1,
      data: {
        code: 'SERVICE_UNAVAILABLE',
        message: 'The Workshop asset service is temporarily unavailable',
      },
    });
    expect(reportFailure).toHaveBeenCalledExactlyOnceWith(failure, {
      boundary: 'http',
      subsystem: 'assets',
      operation: 'generate_upload_token',
      httpStatus: 503,
      httpCode: 'SERVICE_UNAVAILABLE',
      errorProjection: {
        kind: 'WorkshopBlobProtocolError',
        code: 'WORKSHOP_BLOB_PROTOCOL_INVALID',
        classification: 'policy',
      },
    }, request);
  });

  it('assembles cancellation identity from the upload-intent path', async () => {
    const cancelUpload = vi.fn<WorkshopImageAssetTestOperations['cancelUpload']>(
      async () => cancelled,
    );
    const handlers = createWorkshopAssetHttpHandlers({
      getRequestService: () => serviceWith({ cancelUpload }),
      environment,
    });
    const body = { schemaVersion: 1, data: {} };
    const response = await handlers.cancelUpload(
      requestWith(body, `/workshop/api/assets/upload-intents/${uploadIntentId}/cancel`),
      Promise.resolve({ uploadIntentId }),
    );

    expect(response.status).toBe(200);
    await expectExactJsonResponse(response, cancelled);
    expect(cancelUpload).toHaveBeenCalledWith(
      expect.any(Request),
      { schemaVersion: 1, data: { uploadIntentId } },
      environment,
    );
  });

  it('reports cancellation failures through the shared HTTP boundary', async () => {
    const failure = new Error('private cancellation details');
    const reportFailure = vi.fn();
    const handlers = createWorkshopAssetHttpHandlers({
      getRequestService: () => serviceWith({
        cancelUpload: async () => {
          throw failure;
        },
      }),
      environment,
      reportFailure,
    });
    const request = requestWith(
      { schemaVersion: 1, data: {} },
      `/workshop/api/assets/upload-intents/${uploadIntentId}/cancel`,
    );

    const response = await handlers.cancelUpload(
      request,
      Promise.resolve({ uploadIntentId }),
    );

    expect(response.status).toBe(503);
    await expect(response.text()).resolves.not.toContain('private cancellation details');
    expect(reportFailure).toHaveBeenCalledExactlyOnceWith(failure, {
      boundary: 'http',
      subsystem: 'assets',
      operation: 'cancel_upload',
      httpStatus: 503,
      httpCode: 'SERVICE_UNAVAILABLE',
      errorProjection: { kind: 'UnknownFailure' },
    }, request);
  });

  it('forwards the original callback object without rebuilding signed property order', async () => {
    const sdkBody = {
      payload: {
        tokenPayload: uploadIntentId,
        blob: {
          etag: 'callback-etag',
          contentDisposition: 'inline',
          contentType: 'image/png',
          downloadUrl: 'https://private-store.example/source?download=1',
          url: 'https://private-store.example/source',
          pathname: `quarantine/${uploadIntentId}/source`,
        },
      },
      type: 'blob.upload-completed' as const,
    };
    const completeUpload = vi.fn<
      WorkshopImageAssetTestOperations['completeUpload']
    >(async (request, body) => {
      expect(request.bodyUsed).toBe(true);
      expect(request.headers.get('cookie')).toBeNull();
      expect(body).toEqual(sdkBody);
      expect(JSON.stringify(body)).toBe(JSON.stringify(sdkBody));
      return { type: 'blob.upload-completed', response: 'ok' };
    });
    const handlers = createWorkshopAssetHttpHandlers({
      getRequestService: () => serviceWith({ completeUpload }),
      environment: { DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true' },
    });

    const response = await handlers.completeUpload(requestWith(
      sdkBody,
      '/workshop/api/internal/blob/upload-completed',
    ));

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    await expect(response.json()).resolves.toEqual({
      type: 'blob.upload-completed',
      response: 'ok',
    });
  });

  it('keeps token and callback event schemas mutually exclusive', async () => {
    const generateUploadToken = vi.fn<
      WorkshopImageAssetTestOperations['generateUploadToken']
    >();
    const completeUpload = vi.fn<
      WorkshopImageAssetTestOperations['completeUpload']
    >();
    const handlers = createWorkshopAssetHttpHandlers({
      getRequestService: () => serviceWith({
        generateUploadToken,
        completeUpload,
      }),
      environment,
    });

    const malformedToken = await handlers.generateUploadToken(requestWith({
      type: 'blob.generate-client-token',
      payload: {
        pathname: `quarantine/${uploadIntentId}/source`,
        clientPayload: uploadIntentId,
      },
    }, '/workshop/api/assets/uploads'));
    const callbackAtTokenRoute = await handlers.generateUploadToken(requestWith({
      type: 'blob.upload-completed',
      payload: {},
    }, '/workshop/api/assets/uploads'));
    const tokenAtCallbackRoute = await handlers.completeUpload(requestWith({
      type: 'blob.generate-client-token',
      payload: {
        pathname: `quarantine/${uploadIntentId}/source`,
        clientPayload: uploadIntentId,
        multipart: false,
      },
    }, '/workshop/api/internal/blob/upload-completed'));

    expect(malformedToken.status).toBe(400);
    expect(callbackAtTokenRoute.status).toBe(400);
    expect(tokenAtCallbackRoute.status).toBe(400);
    expect(generateUploadToken).not.toHaveBeenCalled();
    expect(completeUpload).not.toHaveBeenCalled();
  });

  it('assembles normalize and attach commands from the URL upload intent', async () => {
    const normalizeUpload = vi.fn<WorkshopImageAssetTestOperations['normalizeUpload']>(
      async () => normalized,
    );
    const attachImage = vi.fn<WorkshopImageAssetTestOperations['attachImage']>(
      async () => attached,
    );
    const handlers = createWorkshopAssetHttpHandlers({
      getRequestService: () => serviceWith({ normalizeUpload, attachImage }),
      environment,
    });
    const params = Promise.resolve({ uploadIntentId });

    const normalizeResponse = await handlers.normalizeUpload(requestWith({
      schemaVersion: 1,
      data: {},
    }), params);
    expect(normalizeResponse.status).toBe(200);
    const normalizedBody = normalizedImageUploadSchemaV1.parse(
      await normalizeResponse.json(),
    );
    expect(normalizedBody).toEqual(normalized);
    // A ready upload is not a preview capability; attach creates the draft-bound reference first.
    expect(normalizedBody).not.toHaveProperty('data.privateObjectId');
    expect(normalizedBody).not.toHaveProperty('data.previewUrl');

    const attachResponse = await handlers.attachImage(requestWith({
      schemaVersion: 1,
      data: {
        draftId,
        expectedRevision: 0,
        operation: { kind: 'create', label: 'Portrait', path: 'assets/portrait.webp' },
      },
    }), params);
    expect(attachResponse.status).toBe(200);
    expect(attachImage).toHaveBeenCalledWith(
      expect.any(Request),
      {
        schemaVersion: 1,
        data: {
          draftId,
          uploadIntentId,
          expectedRevision: 0,
          operation: { kind: 'create', label: 'Portrait', path: 'assets/portrait.webp' },
        },
      },
      environment,
    );

    const extraParameter = await handlers.normalizeUpload(requestWith({
      schemaVersion: 1,
      data: {},
    }), Promise.resolve({ uploadIntentId, unexpected: 'value' }));
    expect(extraParameter.status).toBe(404);
    expect(normalizeUpload).toHaveBeenCalledTimes(1);
  });

  it('streams authorized private bytes without redirecting or exposing storage metadata', async () => {
    const bytes = new Uint8Array([82, 73, 70, 70]);
    const getPreview = vi.fn<WorkshopImageAssetTestOperations['getPreview']>(async () => ({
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
    expect(response.headers.get('cache-control')).toBe(
      'private, max-age=31536000, immutable',
    );
    expect(response.headers.get('content-type')).toBe('image/webp');
    expect(response.headers.get('content-length')).toBe(String(bytes.byteLength));
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    expect(response.headers.get('etag')).toBe('"preview-etag"');
    expect(response.headers.get('location')).toBeNull();
    expect([...new Uint8Array(await response.arrayBuffer())]).toEqual([...bytes]);
    expect([...response.headers.keys()]).not.toContain('x-blob-pathname');
  });

  it('preserves an already quoted strong HTTP ETag', async () => {
    const getPreview = vi.fn<WorkshopImageAssetTestOperations['getPreview']>(async () => ({
      stream: new Blob([new Uint8Array([1])]).stream(),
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

    expect(response.status).toBe(200);
    expect(response.headers.get('etag')).toBe('"already-quoted"');
  });

  it('rejects an unsafe provider ETag and cancels its stream', async () => {
    let cancelled = false;
    const getPreview = vi.fn<WorkshopImageAssetTestOperations['getPreview']>(async () => ({
      stream: new ReadableStream<Uint8Array>({
        cancel() {
          cancelled = true;
        },
      }),
      metadata: { size: 1, etag: 'unsafe"etag' },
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
    const getDraftAssetPreview = vi.fn<
      WorkshopImageAssetTestOperations['getDraftAssetPreview']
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
    expect(response.headers.get('cache-control')).toBe(
      'private, max-age=31536000, immutable',
    );
    expect(response.headers.get('vercel-cdn-cache-control')).toBe('no-store');
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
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
    const beginUpload = vi.fn<WorkshopImageAssetTestOperations['beginUpload']>(async () => {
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
      data: {
        draftId,
        clientRequestId,
        declaredByteLength: 1_024,
        declaredMediaType: 'image/png',
      },
    }));

    expect(response.status).toBe(404);
    await expect(response.text()).resolves.not.toContain('secret');
  });

  it('reports unexpected begin failures without exposing their details', async () => {
    const failure = new Error(
      'provider token: secret; pathname: quarantine/private; url: https://signed.example',
    );
    const reportFailure = vi.fn();
    const handlers = createWorkshopAssetHttpHandlers({
      getRequestService: () => serviceWith({
        beginUpload: async () => {
          throw failure;
        },
      }),
      environment,
      reportFailure,
    });
    const request = requestWith({
      schemaVersion: 1,
      data: {
        draftId,
        clientRequestId,
        declaredByteLength: 1_024,
        declaredMediaType: 'image/png',
      },
    });

    const response = await handlers.beginUpload(request);

    expect(response.status).toBe(503);
    await expect(response.text()).resolves.not.toContain('secret');
    expect(reportFailure).toHaveBeenCalledExactlyOnceWith(failure, {
      boundary: 'http',
      subsystem: 'assets',
      operation: 'begin_upload',
      httpStatus: 503,
      httpCode: 'SERVICE_UNAVAILABLE',
      errorProjection: { kind: 'UnknownFailure' },
    }, request);
  });
});
