import { describe, expect, it, vi } from 'vitest';

import {
  WorkshopImageError,
  WORKSHOP_RAW_IMAGE_MAX_BYTES,
  type AttachedNormalizedImageV1,
  type BegunImageUploadV1,
  type CancelledImageUploadV1,
  type NormalizedImageUploadV1,
} from '@daoyuan/domain/assets';
import type {
  WorkshopImageAttachmentOperations,
} from '@daoyuan/assets/server/attachment-operations';
import type {
  WorkshopImageNormalizationOperations,
} from '@daoyuan/assets/server/normalization-operations';
import type {
  WorkshopImagePreviewOperations,
} from '@daoyuan/assets/server/preview-operations';
import type {
  WorkshopImageUploadOperations,
} from '@daoyuan/assets/server/upload-operations';
import type { WorkshopHttpFailureReporter } from '@daoyuan/workshop-observability/failure';
import { reportWorkshopFailure } from '@daoyuan/workshop-observability/server/reporter';
import {
  collectFailureReports,
  crossSiteMutationHeaders,
  enabledWorkshopEnvironment as environment,
  expectErrorEnvelope,
  expectExactJsonResponse,
  expectPrivateNoStore,
  expectRefusedBeforeInput,
  inexactZoneFlagEnvironment,
  jsonMutationRequest,
  unobservedParams,
  workshopOrigin,
  workshopRequest,
  type MutationHeaders,
} from '@/app/workshop/api/_lib/__tests__/handler-http';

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
      createOperations: dependencies.getRequestService,
    }),
    ...createWorkshopAssetAttachmentHttpHandlers({
      ...common,
      createOperations: dependencies.getRequestService,
    }),
    normalizeUpload: createWorkshopAssetNormalizationHttpHandler({
      ...common,
      createOperations: dependencies.getRequestService,
    }),
    ...createWorkshopAssetPreviewHttpHandlers({
      ...common,
      createOperations: () => {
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

const begun: BegunImageUploadV1 = {
  schemaVersion: 1,
  data: {
    uploadIntentId,
    status: 'reserved',
    uploadDeadlineAt: '2030-01-01T00:03:00.000Z',
    maximumSizeInBytes: 1_024,
    allowedMediaTypes: ['image/jpeg', 'image/png', 'image/webp'],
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
    status: 'expired',
  },
};

const uploadIntentsPath = '/workshop/api/assets/upload-intents';
const normalizePath = `${uploadIntentsPath}/${uploadIntentId}/normalize`;
const privatePreviewPath = `/workshop/api/assets/private/${privateObjectId}`;
const beginCommand = Object.freeze({
  schemaVersion: 1,
  data: Object.freeze({
    draftId,
    clientRequestId,
    declaredByteLength: 1_024,
    declaredMediaType: 'image/png',
  }),
});

function requestWith(
  body: unknown,
  pathname = uploadIntentsPath,
  headers: MutationHeaders = {},
) {
  return jsonMutationRequest(pathname, body, { headers });
}

function draftAssetPreviewPath(contentVersion: string): string {
  return `/workshop/api/drafts/${draftId}/assets/${assetId}/preview/${contentVersion}`;
}

function binaryRequestWith(
  bytes: Uint8Array,
  options: Readonly<{
    pathname?: string;
    contentLength?: string | null;
    contentType?: string;
    headers?: Readonly<Record<string, string>>;
  }> = {},
): Request {
  return workshopRequest(options.pathname ?? normalizePath, {
    method: 'POST',
    headers: {
      ...(options.contentLength === null
        ? {}
        : { 'Content-Length': options.contentLength ?? String(bytes.byteLength) }),
      'Content-Type': options.contentType ?? 'image/png',
      Origin: workshopOrigin,
      'Sec-Fetch-Site': 'same-origin',
      ...options.headers,
    },
    body: bytes.buffer.slice(
      bytes.byteOffset,
      bytes.byteOffset + bytes.byteLength,
    ) as ArrayBuffer,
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
    normalizeUpload: unused,
    attachImage: unused,
    getPreview: unused,
    getDraftAssetPreview: unused,
    ...overrides,
  };
}

function handlersWith(
  overrides: Partial<WorkshopImageAssetTestOperations>,
  reportFailure?: WorkshopHttpFailureReporter,
) {
  return createWorkshopAssetHttpHandlers({
    getRequestService: () => serviceWith(overrides),
    environment,
    ...(reportFailure === undefined ? {} : { reportFailure }),
  });
}

type AssetHandlers = ReturnType<typeof createWorkshopAssetHttpHandlers>;
type HandlerCall = (
  handlers: AssetHandlers,
  request: Request,
  params: Promise<Readonly<Record<string, string>>>,
) => Promise<Response>;

const mutationHandlerCases: readonly (readonly [string, HandlerCall])[] = [
  ['beginUpload', (handlers, request) => handlers.beginUpload(request)],
  ['cancelUpload', (handlers, request, params) => handlers.cancelUpload(request, params)],
  ['normalizeUpload', (handlers, request, params) => handlers.normalizeUpload(request, params)],
  ['attachImage', (handlers, request, params) => handlers.attachImage(request, params)],
];

const previewHandlerCases: readonly (readonly [string, HandlerCall])[] = [
  ['getPrivatePreview', (handlers, request, params) => handlers.getPrivatePreview(request, params)],
  [
    'getDraftAssetPreview',
    (handlers, request, params) => handlers.getDraftAssetPreview(request, params),
  ],
];

describe.each(mutationHandlerCases)('Workshop asset %s mutation guards', (_name, call) => {
  it('fails closed before params, body, or services when the zone flag is not exact', async () => {
    const getRequestService = vi.fn<() => WorkshopImageAssetTestOperations>();
    const handlers = createWorkshopAssetHttpHandlers({
      getRequestService,
      environment: inexactZoneFlagEnvironment,
    });
    const params = unobservedParams();
    const request = requestWith({});

    const response = await call(handlers, request, params);

    await expectRefusedBeforeInput(response, { request, params }, 404, 'NOT_FOUND');
    expect(getRequestService).not.toHaveBeenCalled();
  });

  it.each(crossSiteMutationHeaders)('rejects %s before params, query, body, or services', async (
    _label,
    headers,
  ) => {
    const getRequestService = vi.fn<() => WorkshopImageAssetTestOperations>();
    const handlers = createWorkshopAssetHttpHandlers({ getRequestService, environment });
    const params = unobservedParams();
    const request = requestWith({}, `${uploadIntentsPath}/not-an-id/normalize?unexpected=1`, headers);

    const response = await call(handlers, request, params);

    await expectRefusedBeforeInput(response, { request, params }, 403, 'FORBIDDEN');
    expect(getRequestService).not.toHaveBeenCalled();
  });
});

describe.each(previewHandlerCases)('Workshop asset %s zone gate', (_name, call) => {
  it('fails closed before params or services when the zone flag is not exact', async () => {
    const getRequestService = vi.fn<() => WorkshopImageAssetTestOperations>();
    const handlers = createWorkshopAssetHttpHandlers({
      getRequestService,
      environment: inexactZoneFlagEnvironment,
    });
    const params = unobservedParams();
    const request = workshopRequest(privatePreviewPath);

    const response = await call(handlers, request, params);

    await expectRefusedBeforeInput(response, { request, params }, 404, 'NOT_FOUND');
    expect(getRequestService).not.toHaveBeenCalled();
  });
});

describe('Workshop asset HTTP handlers', () => {
  it('reports normalization runtime failures before reading the image body', async () => {
    const reports = collectFailureReports();
    const handlers = createWorkshopAssetHttpHandlers({
      getRequestService: () => {
        throw Object.assign(new Error('private database credential'), {
          code: 'WORKSHOP_DATABASE_CONFIGURATION_INVALID',
        });
      },
      environment,
      reportFailure: reportWorkshopFailure,
    });
    const request = binaryRequestWith(Uint8Array.from([1, 2]));
    const response = await handlers.normalizeUpload(request, Promise.resolve({ uploadIntentId }));

    expect(response.status).toBe(503);
    expect(request.bodyUsed).toBe(false);
    expect(reports).toHaveLength(1);
    expect(reports[0]).toMatchObject({
      operation: 'normalize_upload',
      httpStatus: 503,
      httpCode: 'SERVICE_UNAVAILABLE',
      error: { phase: 'runtime_initialization', classification: 'database_configuration' },
    });
    expect(response.headers.get('X-Workshop-Failure-Id')).toBe(reports[0]!.failureId);
    expect(JSON.stringify(reports)).not.toContain('private database credential');
    expect(await response.text()).not.toContain('private database credential');
  });

  it('fails closed on invalid origin configuration before query, body, or services', async () => {
    const reports = collectFailureReports();
    const getRequestService = vi.fn<() => WorkshopImageAssetTestOperations>();
    const handlers = createWorkshopAssetHttpHandlers({
      getRequestService,
      environment: {
        DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true',
        PUBLIC_SITE_ORIGIN: 'https://private-config.example/',
      },
    });
    const request = requestWith(
      {},
      `${uploadIntentsPath}?unexpected=1`,
      { Origin: 'https://private-origin.example', Cookie: 'session=private-session' },
    );

    const response = await handlers.beginUpload(request);

    expect(getRequestService).not.toHaveBeenCalled();
    expect(reports).toHaveLength(1);
    expect(reports[0]).toMatchObject({
      operation: 'begin_upload',
      httpStatus: 503,
      httpCode: 'SERVICE_UNAVAILABLE',
      error: { phase: 'mutation_boundary', classification: 'configuration' },
    });
    expect(response.headers.get('X-Workshop-Failure-Id')).toBe(reports[0]!.failureId);
    expectPrivateNoStore(response);
    expect(JSON.stringify(reports)).not.toMatch(/private-origin|private-session|private-config|cookie/iu);
    await expectRefusedBeforeInput(response, { request }, 503, 'SERVICE_UNAVAILABLE');
  });

  it('accepts the current begin command and answers with exact private bytes', async () => {
    const beginUpload = vi.fn<WorkshopImageAssetTestOperations['beginUpload']>(
      async () => begun,
    );
    const handlers = handlersWith({ beginUpload });
    const request = requestWith(beginCommand);

    const response = await handlers.beginUpload(request);

    expect(response.status).toBe(201);
    expectPrivateNoStore(response);
    await expectExactJsonResponse(response, begun);
    expect(beginUpload).toHaveBeenCalledWith(request, beginCommand, environment);
  });

  it('strips additive begin command fields before the operation', async () => {
    const beginUpload = vi.fn<WorkshopImageAssetTestOperations['beginUpload']>(
      async () => begun,
    );
    const handlers = handlersWith({ beginUpload });

    const response = await handlers.beginUpload(requestWith({
      ...beginCommand,
      attackerChosenPathname: 'some-other-store/private.webp',
    }));

    expect(response.status).toBe(201);
    expect(beginUpload.mock.calls[0]?.[1]).toEqual(beginCommand);
  });

  it.each([
    ['an unknown schema version', { ...beginCommand, schemaVersion: 2 }, uploadIntentsPath],
    ['a query string', beginCommand, `${uploadIntentsPath}?unsafe=1`],
  ] as const)('rejects a begin command with %s', async (_label, body, pathname) => {
    const beginUpload = vi.fn<WorkshopImageAssetTestOperations['beginUpload']>(
      async () => begun,
    );
    const handlers = handlersWith({ beginUpload });

    const response = await handlers.beginUpload(requestWith(body, pathname));

    await expectErrorEnvelope(response, 400, 'INVALID_REQUEST');
    expect(beginUpload).not.toHaveBeenCalled();
  });

  it('assembles cancellation identity from the upload-intent path', async () => {
    const cancelUpload = vi.fn<WorkshopImageAssetTestOperations['cancelUpload']>(
      async () => cancelled,
    );
    const handlers = handlersWith({ cancelUpload });
    const body = { schemaVersion: 1, data: {} };
    const response = await handlers.cancelUpload(
      requestWith(body, `${uploadIntentsPath}/${uploadIntentId}/cancel`),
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
    const handlers = handlersWith({
      cancelUpload: async () => {
        throw failure;
      },
    }, reportFailure);
    const request = requestWith(
      { schemaVersion: 1, data: {} },
      `${uploadIntentsPath}/${uploadIntentId}/cancel`,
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
      method: 'POST',
      httpStatus: 503,
      httpCode: 'SERVICE_UNAVAILABLE',
      errorProjection: { kind: 'UnknownFailure' },
    }, request);
  });

  it('opens the source only inside the operation and reads the exact binary body', async () => {
    const source = Uint8Array.from([1, 2, 3, 4]);
    const normalizeUpload = vi.fn<WorkshopImageAssetTestOperations['normalizeUpload']>(
      async (request, _command, openSource) => {
        expect(request.bodyUsed).toBe(false);
        const opened = openSource();
        expect(opened).toMatchObject({ byteLength: source.byteLength, mediaType: 'image/png' });
        await expect(opened.readBytes(new AbortController().signal)).resolves.toEqual(source);
        return normalized;
      },
    );
    const attachImage = vi.fn<WorkshopImageAssetTestOperations['attachImage']>(
      async () => attached,
    );
    const handlers = handlersWith({ normalizeUpload, attachImage });
    const params = Promise.resolve({ uploadIntentId });
    const request = binaryRequestWith(source);

    const normalizeResponse = await handlers.normalizeUpload(request, params);

    expect(normalizeResponse.status).toBe(200);
    const normalizedBody = await normalizeResponse.json();
    expect(normalizedBody).toEqual(normalized);
    expect(normalizeUpload).toHaveBeenCalledWith(
      request,
      { schemaVersion: 1, data: { uploadIntentId } },
      expect.any(Function),
      environment,
    );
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

    const extraParameter = await handlers.normalizeUpload(
      binaryRequestWith(source),
      Promise.resolve({ uploadIntentId, unexpected: 'value' }),
    );
    expect(extraParameter.status).toBe(404);
    expect(normalizeUpload).toHaveBeenCalledOnce();
  });

  it.each([
    ['unknown length', { contentLength: null }, 400],
    ['chunked transfer', { headers: { 'Transfer-Encoding': 'chunked' } }, 400],
    ['encoded body', { headers: { 'Content-Encoding': 'gzip' } }, 400],
    ['oversize length', { contentLength: String(WORKSHOP_RAW_IMAGE_MAX_BYTES + 1) }, 413],
    ['unsupported MIME', { contentType: 'image/gif' }, 415],
  ] as const)('answers an unusable %s frame without reporting a failure', async (
    _label,
    requestOptions,
    expectedStatus,
  ) => {
    const reportFailure = vi.fn();
    const normalizeUpload = vi.fn<WorkshopImageAssetTestOperations['normalizeUpload']>(
      async (_request, _command, openSource) => {
        openSource();
        return normalized;
      },
    );
    const handlers = handlersWith({ normalizeUpload }, reportFailure);

    const response = await handlers.normalizeUpload(
      binaryRequestWith(Uint8Array.from([1, 2, 3, 4]), requestOptions),
      Promise.resolve({ uploadIntentId }),
    );

    expect(response.status).toBe(expectedStatus);
    expect(normalizeUpload).toHaveBeenCalledOnce();
    expect(reportFailure).not.toHaveBeenCalled();
  });

  it.each([
    ['short', Uint8Array.from([1, 2, 3])],
    ['long', Uint8Array.from([1, 2, 3, 4, 5])],
    ['missing', null],
  ] as const)('maps a %s binary body to a declared size mismatch', async (
    _label,
    source,
  ) => {
    const normalizeUpload = vi.fn<WorkshopImageAssetTestOperations['normalizeUpload']>(
      async (_request, _command, openSource) => {
        await openSource().readBytes(new AbortController().signal);
        return normalized;
      },
    );
    const handlers = handlersWith({ normalizeUpload });
    const request = source === null
      ? workshopRequest(normalizePath, {
        method: 'POST',
        headers: {
          'Content-Length': '4',
          'Content-Type': 'image/png',
          Origin: workshopOrigin,
          'Sec-Fetch-Site': 'same-origin',
        },
      })
      : binaryRequestWith(source, { contentLength: '4' });

    const response = await handlers.normalizeUpload(
      request,
      Promise.resolve({ uploadIntentId }),
    );

    expect(response.status).toBe(422);
    await expect(response.json()).resolves.toMatchObject({
      data: { code: 'UPLOAD_DECLARED_SIZE_MISMATCH' },
    });
  });

  it('streams authorized private bytes without redirecting or exposing storage metadata', async () => {
    const bytes = new Uint8Array([82, 73, 70, 70]);
    const getPreview = vi.fn<WorkshopImageAssetTestOperations['getPreview']>(async () => ({
      stream: new Blob([bytes]).stream(),
      metadata: { size: bytes.byteLength, etag: 'preview-etag' },
    }));
    const handlers = handlersWith({ getPreview });
    const request = workshopRequest(privatePreviewPath);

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
    const handlers = handlersWith({ getPreview });

    const response = await handlers.getPrivatePreview(
      workshopRequest(privatePreviewPath),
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
    const handlers = handlersWith({ getPreview });

    const response = await handlers.getPrivatePreview(
      workshopRequest(privatePreviewPath),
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
    const handlers = handlersWith({ getDraftAssetPreview });
    const contentVersion = 'c'.repeat(64);
    const request = workshopRequest(draftAssetPreviewPath(contentVersion));

    const response = await handlers.getDraftAssetPreview(
      request,
      Promise.resolve({ draftId, assetId, contentVersion }),
    );

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe(
      'private, max-age=31536000, immutable',
    );
    expect(response.headers.get('cloudflare-cdn-cache-control')).toBe('no-store');
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    expect(response.headers.get('content-security-policy')).toBe("default-src 'none'; sandbox");
    expect(response.headers.get('cross-origin-resource-policy')).toBe('same-origin');
    expect(response.headers.get('content-type')).toBe('image/webp');
    expect(response.headers.get('content-length')).toBe('3');
    expect(response.headers.get('etag')).toBe('"asset-etag"');
    expect(getDraftAssetPreview).toHaveBeenCalledWith(
      request,
      { schemaVersion: 1, data: { draftId, assetId, contentVersion } },
      environment,
    );
    const serializedHeaders = JSON.stringify(Object.fromEntries(response.headers));
    expect(serializedHeaders).not.toContain(privateObjectId);
    expect(serializedHeaders).not.toContain('pathname');
    expect(serializedHeaders).not.toContain('sha256');
  });

  it('answers 404 without caching when the Draft asset preview version is malformed', async () => {
    const getDraftAssetPreview = vi.fn<WorkshopImageAssetTestOperations['getDraftAssetPreview']>();
    const handlers = handlersWith({ getDraftAssetPreview });
    const contentVersion = 'not-a-hash';

    const response = await handlers.getDraftAssetPreview(
      workshopRequest(draftAssetPreviewPath(contentVersion)),
      Promise.resolve({ draftId, assetId, contentVersion }),
    );

    expect(response.status).toBe(404);
    expect(getDraftAssetPreview).not.toHaveBeenCalled();
    expect(response.headers.get('cache-control') ?? '').not.toContain('immutable');
  });

  it('answers 404 without caching when the operation reports another version', async () => {
    const getDraftAssetPreview = vi.fn<WorkshopImageAssetTestOperations['getDraftAssetPreview']>(async () => {
      throw new WorkshopImageError('ASSET_NOT_FOUND', 'x');
    });
    const handlers = handlersWith({ getDraftAssetPreview });
    const contentVersion = '0'.repeat(64);

    const response = await handlers.getDraftAssetPreview(
      workshopRequest(draftAssetPreviewPath(contentVersion)),
      Promise.resolve({ draftId, assetId, contentVersion }),
    );

    expect(response.status).toBe(404);
    expect(getDraftAssetPreview).toHaveBeenCalledOnce();
    expect(response.headers.get('cache-control') ?? '').not.toContain('immutable');
  });

  it('maps domain failures to stable no-store envelopes without returning error details', async () => {
    const privateMessage = 'asset-domain-failure-test-sentinel';
    const beginUpload = vi.fn<WorkshopImageAssetTestOperations['beginUpload']>(async () => {
      throw new WorkshopImageError(
        'UPLOAD_INTENT_NOT_FOUND',
        privateMessage,
      );
    });
    const handlers = handlersWith({ beginUpload });

    const response = await handlers.beginUpload(requestWith(beginCommand));

    expect(response.status).toBe(404);
    await expect(response.text()).resolves.not.toContain(privateMessage);
  });

  it('reports unexpected begin failures without exposing their details', async () => {
    const privateToken = 'asset-provider-token-test-sentinel';
    const failure = new Error(
      `provider token: ${privateToken}; pathname: hidden/private; url: https://signed.example`,
    );
    const reportFailure = vi.fn();
    const handlers = handlersWith({
      beginUpload: async () => {
        throw failure;
      },
    }, reportFailure);
    const request = requestWith(beginCommand);

    const response = await handlers.beginUpload(request);

    expect(response.status).toBe(503);
    await expect(response.text()).resolves.not.toContain(privateToken);
    expect(reportFailure).toHaveBeenCalledExactlyOnceWith(failure, {
      boundary: 'http',
      subsystem: 'assets',
      operation: 'begin_upload',
      method: 'POST',
      httpStatus: 503,
      httpCode: 'SERVICE_UNAVAILABLE',
      errorProjection: { kind: 'UnknownFailure' },
    }, request);
  });
});
