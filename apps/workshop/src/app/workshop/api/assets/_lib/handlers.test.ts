import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  WorkshopImageError,
  WORKSHOP_RAW_IMAGE_MAX_BYTES,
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
import type { SanitizedWorkshopFailure, WorkshopHttpFailureReporter } from '@/platform/observability';
import { reportWorkshopServerFailure } from '@/platform/observability/server';
import {
  installWorkshopFailureReporter,
  reportWorkshopFailure,
} from '@/platform/observability/server/reporter';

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
  now?: () => Date;
}>;

function createWorkshopAssetHttpHandlers(dependencies: TestHandlerDependencies) {
  const common = {
    environment: dependencies.environment,
    ...(dependencies.reportFailure === undefined
      ? {}
      : { reportFailure: dependencies.reportFailure }),
    ...(dependencies.now === undefined ? {} : { now: dependencies.now }),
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

function binaryRequestWith(
  bytes: Uint8Array,
  options: Readonly<{
    pathname?: string;
    contentLength?: string | null;
    contentType?: string;
    headers?: Readonly<Record<string, string>>;
  }> = {},
): Request {
  return new Request(
    `https://daoyuan.example${
      options.pathname
      ?? `/workshop/api/assets/upload-intents/${uploadIntentId}/normalize`
    }`,
    {
      method: 'POST',
      headers: {
        ...(options.contentLength === null
          ? {}
          : { 'Content-Length': options.contentLength ?? String(bytes.byteLength) }),
        'Content-Type': options.contentType ?? 'image/png',
        Origin: publicSiteOrigin,
        'Sec-Fetch-Site': 'same-origin',
        ...options.headers,
      },
      body: bytes.buffer.slice(
        bytes.byteOffset,
        bytes.byteOffset + bytes.byteLength,
      ) as ArrayBuffer,
    },
  );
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
    authorizeNormalization: unused,
    rejectNormalization: unused,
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

afterEach(() => installWorkshopFailureReporter(() => undefined));

describe('Workshop asset HTTP handlers', () => {
  it('reports normalization runtime failures before reading the image body', async () => {
    const reports: SanitizedWorkshopFailure[] = [];
    installWorkshopFailureReporter((error, context) => {
      const report = reportWorkshopServerFailure(error, 'cloudflare-worker', context);
      if (report) reports.push(report);
      return report;
    });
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

  it('fails closed before resolving runtime services when the zone is disabled', async () => {
    const getRequestService = vi.fn<() => WorkshopImageAssetTestOperations>();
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
        message: expect.any(String),
      },
    });
  });

  it('fails closed on invalid origin configuration before query, body, or services', async () => {
    const reports: SanitizedWorkshopFailure[] = [];
    installWorkshopFailureReporter((error, context) => {
      const report = reportWorkshopServerFailure(error, 'cloudflare-worker', context);
      if (report) reports.push(report);
      return report;
    });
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
      '/workshop/api/assets/upload-intents?unexpected=1',
      { Origin: 'https://private-origin.example', Cookie: 'session=private-session' },
    );

    const response = await handlers.beginUpload(request);

    expect(response.status).toBe(503);
    expect(request.bodyUsed).toBe(false);
    expect(getRequestService).not.toHaveBeenCalled();
    expect(reports).toHaveLength(1);
    expect(reports[0]).toMatchObject({
      operation: 'begin_upload',
      httpStatus: 503,
      httpCode: 'SERVICE_UNAVAILABLE',
      error: { phase: 'mutation_boundary', classification: 'configuration' },
    });
    expect(response.headers.get('X-Workshop-Failure-Id')).toBe(reports[0]!.failureId);
    expect(response.headers.get('Cache-Control')).toBe('private, no-store');
    expect(JSON.stringify(reports)).not.toMatch(/private-origin|private-session|private-config|cookie/iu);
    await expect(response.json()).resolves.toEqual({
      schemaVersion: 1,
      data: {
        code: 'SERVICE_UNAVAILABLE',
        message: expect.any(String),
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
        message: expect.any(String),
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
      method: 'POST',
      httpStatus: 503,
      httpCode: 'SERVICE_UNAVAILABLE',
      errorProjection: { kind: 'UnknownFailure' },
    }, request);
  });

  it('authorizes before reading and normalizes only the exact binary body', async () => {
    const source = Uint8Array.from([1, 2, 3, 4]);
    const admission = {
      uploadIntentId,
      declaredByteLength: source.byteLength,
      declaredMediaType: 'image/png' as const,
      uploadDeadlineAt: new Date('2030-01-01T00:03:00.000Z'),
    };
    const authorizeNormalization = vi.fn<
      WorkshopImageAssetTestOperations['authorizeNormalization']
    >(async (request) => {
      expect(request.bodyUsed).toBe(false);
      return admission;
    });
    const normalizeUpload = vi.fn<WorkshopImageAssetTestOperations['normalizeUpload']>(
      async (request, _command, received) => {
        expect(request.bodyUsed).toBe(true);
        expect(received).toEqual({ bytes: source, mediaType: 'image/png' });
        return normalized;
      },
    );
    const attachImage = vi.fn<WorkshopImageAssetTestOperations['attachImage']>(
      async () => attached,
    );
    const handlers = createWorkshopAssetHttpHandlers({
      getRequestService: () => serviceWith({
        authorizeNormalization,
        normalizeUpload,
        attachImage,
      }),
      environment,
      now: () => new Date('2030-01-01T00:00:00.000Z'),
    });
    const params = Promise.resolve({ uploadIntentId });
    const request = binaryRequestWith(source);

    const normalizeResponse = await handlers.normalizeUpload(request, params);

    expect(normalizeResponse.status).toBe(200);
    const normalizedBody = normalizedImageUploadSchemaV1.parse(
      await normalizeResponse.json(),
    );
    expect(normalizedBody).toEqual(normalized);
    expect(authorizeNormalization).toHaveBeenCalledWith(
      request,
      { schemaVersion: 1, data: { uploadIntentId } },
      environment,
    );
    expect(normalizeUpload).toHaveBeenCalledWith(
      request,
      { schemaVersion: 1, data: { uploadIntentId } },
      { bytes: source, mediaType: 'image/png' },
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
    expect(authorizeNormalization).toHaveBeenCalledOnce();
    expect(normalizeUpload).toHaveBeenCalledOnce();
  });

  it.each([
    ['unknown length', { contentLength: null }, 400],
    ['oversize length', { contentLength: String(WORKSHOP_RAW_IMAGE_MAX_BYTES + 1) }, 413],
    ['unsupported MIME', { contentType: 'image/gif' }, 415],
    ['declared MIME mismatch', { contentType: 'image/jpeg' }, 415],
    ['declared length mismatch', { contentLength: '3' }, 422],
  ] as const)('rejects %s after authorization but before normalization', async (
    _label,
    requestOptions,
    expectedStatus,
  ) => {
    const source = Uint8Array.from([1, 2, 3, 4]);
    const authorizeNormalization = vi.fn<
      WorkshopImageAssetTestOperations['authorizeNormalization']
    >(async () => ({
      uploadIntentId,
      declaredByteLength: source.byteLength,
      declaredMediaType: 'image/png',
      uploadDeadlineAt: new Date('2030-01-01T00:03:00.000Z'),
    }));
    const normalizeUpload = vi.fn<WorkshopImageAssetTestOperations['normalizeUpload']>();
    const rejectNormalization = vi.fn<
      WorkshopImageAssetTestOperations['rejectNormalization']
    >(async () => undefined);
    const handlers = createWorkshopAssetHttpHandlers({
      getRequestService: () => serviceWith({
        authorizeNormalization,
        rejectNormalization,
        normalizeUpload,
      }),
      environment,
      now: () => new Date('2030-01-01T00:00:00.000Z'),
    });

    const response = await handlers.normalizeUpload(
      binaryRequestWith(source, requestOptions),
      Promise.resolve({ uploadIntentId }),
    );

    expect(response.status).toBe(expectedStatus);
    expect(authorizeNormalization).toHaveBeenCalledOnce();
    expect(rejectNormalization).toHaveBeenCalledOnce();
    expect(normalizeUpload).not.toHaveBeenCalled();
  });

  it.each([
    ['short', Uint8Array.from([1, 2, 3])],
    ['long', Uint8Array.from([1, 2, 3, 4, 5])],
  ] as const)('durably rejects a %s binary body after admission', async (
    _label,
    source,
  ) => {
    const authorizeNormalization = vi.fn<
      WorkshopImageAssetTestOperations['authorizeNormalization']
    >(async () => ({
      uploadIntentId,
      declaredByteLength: 4,
      declaredMediaType: 'image/png',
      uploadDeadlineAt: new Date('2030-01-01T00:03:00.000Z'),
    }));
    const rejectNormalization = vi.fn<
      WorkshopImageAssetTestOperations['rejectNormalization']
    >(async () => undefined);
    const normalizeUpload = vi.fn<WorkshopImageAssetTestOperations['normalizeUpload']>();
    const handlers = createWorkshopAssetHttpHandlers({
      getRequestService: () => serviceWith({
        authorizeNormalization,
        rejectNormalization,
        normalizeUpload,
      }),
      environment,
      now: () => new Date('2030-01-01T00:00:00.000Z'),
    });

    const response = await handlers.normalizeUpload(
      binaryRequestWith(source, { contentLength: '4' }),
      Promise.resolve({ uploadIntentId }),
    );

    expect(response.status).toBe(422);
    expect(rejectNormalization).toHaveBeenCalledOnce();
    expect(normalizeUpload).not.toHaveBeenCalled();
  });

  it('durably rejects a missing binary body after admission', async () => {
    const authorizeNormalization = vi.fn<
      WorkshopImageAssetTestOperations['authorizeNormalization']
    >(async () => ({
      uploadIntentId,
      declaredByteLength: 4,
      declaredMediaType: 'image/png',
      uploadDeadlineAt: new Date('2030-01-01T00:03:00.000Z'),
    }));
    const rejectNormalization = vi.fn<
      WorkshopImageAssetTestOperations['rejectNormalization']
    >(async () => undefined);
    const normalizeUpload = vi.fn<WorkshopImageAssetTestOperations['normalizeUpload']>();
    const handlers = createWorkshopAssetHttpHandlers({
      getRequestService: () => serviceWith({
        authorizeNormalization,
        rejectNormalization,
        normalizeUpload,
      }),
      environment,
      now: () => new Date('2030-01-01T00:00:00.000Z'),
    });
    const request = new Request(
      `https://daoyuan.example/workshop/api/assets/upload-intents/${
        uploadIntentId
      }/normalize`,
      {
        method: 'POST',
        headers: {
          'Content-Length': '4',
          'Content-Type': 'image/png',
          Origin: publicSiteOrigin,
          'Sec-Fetch-Site': 'same-origin',
        },
      },
    );

    const response = await handlers.normalizeUpload(
      request,
      Promise.resolve({ uploadIntentId }),
    );

    expect(response.status).toBe(422);
    expect(rejectNormalization).toHaveBeenCalledOnce();
    expect(normalizeUpload).not.toHaveBeenCalled();
  });

  it('rejects an expired admission without claiming normalization', async () => {
    const source = Uint8Array.from([1, 2, 3, 4]);
    const authorizeNormalization = vi.fn<
      WorkshopImageAssetTestOperations['authorizeNormalization']
    >(async () => ({
      uploadIntentId,
      declaredByteLength: source.byteLength,
      declaredMediaType: 'image/png',
      uploadDeadlineAt: new Date('2030-01-01T00:03:00.000Z'),
    }));
    const normalizeUpload = vi.fn<WorkshopImageAssetTestOperations['normalizeUpload']>();
    const rejectNormalization = vi.fn<
      WorkshopImageAssetTestOperations['rejectNormalization']
    >(async () => undefined);
    const handlers = createWorkshopAssetHttpHandlers({
      getRequestService: () => serviceWith({
        authorizeNormalization,
        rejectNormalization,
        normalizeUpload,
      }),
      environment,
      now: () => new Date('2030-01-01T00:03:00.000Z'),
    });

    const response = await handlers.normalizeUpload(
      binaryRequestWith(source),
      Promise.resolve({ uploadIntentId }),
    );

    expect(response.status).toBe(410);
    expect(rejectNormalization).toHaveBeenCalledOnce();
    expect(normalizeUpload).not.toHaveBeenCalled();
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
        'private pathname: hidden/source; token: secret',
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
      'provider token: secret; pathname: hidden/private; url: https://signed.example',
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
      method: 'POST',
      httpStatus: 503,
      httpCode: 'SERVICE_UNAVAILABLE',
      errorProjection: { kind: 'UnknownFailure' },
    }, request);
  });
});
