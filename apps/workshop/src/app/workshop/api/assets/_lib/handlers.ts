import 'server-only';

import {
  evaluateWorkshopBrowserMutation,
  reportWorkshopBrowserMutationConfigurationFailure,
} from '@/app/workshop/api/_lib/browser-mutation';
import {
  WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES,
  WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE,
  WORKSHOP_RAW_IMAGE_MAX_BYTES,
  WorkshopImageError,
  attachNormalizedImageBodySchemaV1,
  attachNormalizedImageCommandSchemaV1,
  attachedNormalizedImageSchemaV1,
  beginImageUploadCommandCodec,
  begunImageUploadSchemaV1,
  cancelImageUploadBodySchemaV1,
  cancelImageUploadCommandSchemaV1,
  cancelledImageUploadSchemaV1,
  getDraftAssetPreviewCommandSchemaV1,
  getPrivateImagePreviewCommandSchemaV1,
  normalizeImageUploadCommandSchemaV1,
  normalizedImageUploadSchemaV1,
  workshopImageUploadIntentIdSchema,
  workshopPrivateImageObjectIdSchema,
  workshopSourceImageMediaTypeSchema,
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
import { assetIdSchema } from '@/modules/content/domain';
import { workshopBrowserJsonResponse } from '@/platform/browser-json';
import {
  WORKSHOP_API_RESPONSE_SECURITY_HEADERS,
  hasNoRequestBody,
  parseWorkshopJson,
} from '@/app/workshop/api/_lib/http';
import { z } from 'zod';
import type { WorkshopHttpFailureReporter } from '@/platform/observability';
import { reportWorkshopHttpFailure } from '@/platform/observability';
import { runWorkshopFailurePhaseSync } from '@/platform/observability/server/failure-phase';

import {
  WORKSHOP_ASSET_NO_STORE_HEADERS,
  WORKSHOP_ASSET_PREVIEW_CACHE_HEADERS,
  hasNoQueryParameters,
  projectWorkshopAssetError,
  workshopAssetError,
} from './http';

const readableByteStreamSchema = z.custom<ReadableStream<Uint8Array>>(
  (value) => value instanceof ReadableStream,
  'Private image body must be a readable stream',
);
const privatePreviewStreamSchema = z.strictObject({
  stream: readableByteStreamSchema,
}).passthrough();
const privatePreviewReadSchema = z.strictObject({
  stream: readableByteStreamSchema,
  metadata: z.strictObject({
    etag: z.string().min(1).max(1_024).refine(
      (value) => (
        /^[!#-~]+$/u.test(value)
        || /^"[\u0021\u0023-\u007e]*"$/u.test(value)
      ),
      'Private image ETag must be a strong HTTP entity tag or opaque provider token',
    ),
    size: z.number().int().positive().max(WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES).safe(),
  }).passthrough(),
}).passthrough();

const uploadIntentParametersSchema = z.strictObject({
  uploadIntentId: workshopImageUploadIntentIdSchema,
});
const privateObjectParametersSchema = z.strictObject({
  privateObjectId: workshopPrivateImageObjectIdSchema,
});
const draftAssetParametersSchema = z.strictObject({
  draftId: z.uuidv7(),
  assetId: assetIdSchema,
});

const PRIVATE_PREVIEW_HEADERS = Object.freeze({
  ...WORKSHOP_ASSET_PREVIEW_CACHE_HEADERS,
  ...WORKSHOP_API_RESPONSE_SECURITY_HEADERS,
  'Content-Security-Policy': "default-src 'none'; sandbox",
  'Cross-Origin-Resource-Policy': 'same-origin',
} satisfies Readonly<Record<string, string>>);

function previewEtagHeader(etag: string): string {
  return etag.startsWith('"') ? etag : `"${etag}"`;
}

type DynamicParameter = Readonly<Record<string, string>>;
type WorkshopAssetHandlerDependencies = Readonly<{
  environment: Readonly<Record<string, string | undefined>>;
  reportFailure?: WorkshopHttpFailureReporter;
  now?: () => Date;
}>;

export type WorkshopAssetUploadHandlerDependencies =
  WorkshopAssetHandlerDependencies & Readonly<{
    getOperations: () => WorkshopImageUploadOperations;
  }>;

export type WorkshopAssetNormalizationHandlerDependencies =
  WorkshopAssetHandlerDependencies & Readonly<{
    getOperations: () => WorkshopImageNormalizationOperations;
  }>;

export type WorkshopAssetAttachmentHandlerDependencies =
  WorkshopAssetHandlerDependencies & Readonly<{
    getOperations: () => WorkshopImageAttachmentOperations;
  }>;

export type WorkshopAssetPreviewHandlerDependencies =
  WorkshopAssetHandlerDependencies & Readonly<{
    getOperations: () => WorkshopImagePreviewOperations;
  }>;

function reportAssetFailure(
  dependencies: WorkshopAssetHandlerDependencies,
  request: Request,
  error: unknown,
  operation: string,
): Response {
  return reportWorkshopHttpFailure(
    dependencies.reportFailure ?? (() => undefined),
    error,
    'assets',
    operation,
    projectWorkshopAssetError(error),
    request,
  );
}

function isWorkshopEnabled(
  environment: Readonly<Record<string, string | undefined>>,
): boolean {
  return environment.DAOYUAN_WORKSHOP_ZONE_ENABLED === 'true';
}

async function readCommand<Command>(
  request: Request,
  schema: z.ZodType<Command>,
): Promise<Readonly<{ ok: true; command: Command }> | Readonly<{ ok: false; response: Response }>> {
  if (!hasNoQueryParameters(request)) {
    return { ok: false, response: workshopAssetError('INVALID_REQUEST', 400) };
  }
  const body = await parseWorkshopJson(request, schema);
  if (!body.ok) {
    return { ok: false, response: workshopAssetError(body.code, body.status) };
  }
  return { ok: true, command: body.value };
}

async function readParameters<Parameters>(
  params: Promise<DynamicParameter>,
  schema: z.ZodType<Parameters>,
): Promise<Parameters | null> {
  const parsed = schema.safeParse(await params);
  return parsed.success ? parsed.data : null;
}

function assembleCommand<Command>(
  schema: z.ZodType<Command>,
  body: Readonly<{ schemaVersion: 1; data: object }>,
  locator: object,
): Command {
  return schema.parse({
    schemaVersion: body.schemaVersion,
    data: { ...body.data, ...locator },
  });
}

function disabled(dependencies: WorkshopAssetHandlerDependencies): Response | null {
  return isWorkshopEnabled(dependencies.environment)
    ? null
    : workshopAssetError('NOT_FOUND', 404);
}

function guardBrowserMutation(
  request: Request,
  dependencies: WorkshopAssetHandlerDependencies,
  operation: string,
): Response | null {
  const result = evaluateWorkshopBrowserMutation(
    request,
    dependencies.environment,
  );
  if (result.ok) return null;
  return result.reason === 'CONFIGURATION_INVALID'
    ? reportWorkshopBrowserMutationConfigurationFailure(
      request, workshopAssetError('SERVICE_UNAVAILABLE', 503), 'assets', operation,
    )
    : workshopAssetError('FORBIDDEN', 403);
}

function parseExactContentLength(request: Request): number | null {
  const value = request.headers.get('Content-Length');
  if (value === null || !/^[1-9][0-9]*$/u.test(value)) return null;
  const byteLength = Number(value);
  return Number.isSafeInteger(byteLength) ? byteLength : null;
}

async function readWithAbort(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  signal: AbortSignal,
): Promise<ReadableStreamReadResult<Uint8Array>> {
  signal.throwIfAborted();
  let rejectAbort: ((reason: unknown) => void) | undefined;
  const aborted = new Promise<never>((_resolve, reject) => {
    rejectAbort = reject;
  });
  const onAbort = () => rejectAbort?.(signal.reason);
  signal.addEventListener('abort', onAbort, { once: true });
  try {
    return await Promise.race([reader.read(), aborted]);
  } finally {
    signal.removeEventListener('abort', onAbort);
  }
}

async function readExactNormalizationBody(
  request: Request,
  expectedByteLength: number,
  deadlineAt: Date,
  now: () => Date,
): Promise<Uint8Array> {
  const remainingMs = deadlineAt.getTime() - now().getTime();
  if (remainingMs <= 0) {
    throw new WorkshopImageError(
      'UPLOAD_INTENT_EXPIRED',
      'The image upload deadline has expired',
    );
  }
  if (request.body === null) {
    throw new WorkshopImageError(
      'UPLOAD_DECLARED_SIZE_MISMATCH',
      'The image upload body is missing',
    );
  }

  const timeout = new AbortController();
  const timeoutId = setTimeout(() => timeout.abort(new WorkshopImageError(
    'UPLOAD_INTENT_EXPIRED',
    'The image upload exceeded its deadline',
  )), remainingMs);
  const signal = AbortSignal.any([request.signal, timeout.signal]);
  const reader = request.body.getReader();
  const bytes = new Uint8Array(expectedByteLength);
  let offset = 0;
  try {
    for (;;) {
      const chunk = await readWithAbort(reader, signal);
      if (chunk.done) break;
      if (offset + chunk.value.byteLength > expectedByteLength) {
        throw new WorkshopImageError(
          'UPLOAD_DECLARED_SIZE_MISMATCH',
          'The image upload body exceeds its declared byte length',
        );
      }
      bytes.set(chunk.value, offset);
      offset += chunk.value.byteLength;
    }
  } catch (error) {
    await reader.cancel(error).catch(() => undefined);
    throw error;
  } finally {
    clearTimeout(timeoutId);
    reader.releaseLock();
  }
  if (offset !== expectedByteLength) {
    throw new WorkshopImageError(
      'UPLOAD_DECLARED_SIZE_MISMATCH',
      'The image upload body is shorter than its declared byte length',
    );
  }
  return bytes;
}

export function createWorkshopAssetUploadHttpHandlers(
  dependencies: WorkshopAssetUploadHandlerDependencies,
) {
  async function beginUpload(request: Request): Promise<Response> {
    const unavailable = disabled(dependencies);
    if (unavailable) return unavailable;
    const denied = guardBrowserMutation(request, dependencies, 'begin_upload');
    if (denied) return denied;
    const parsed = await readCommand(request, beginImageUploadCommandCodec.decodedSchema);
    if (!parsed.ok) return parsed.response;
    try {
      const operations = runWorkshopFailurePhaseSync('runtime_initialization', () => dependencies.getOperations());
      const result = await operations.beginUpload(
        request,
        parsed.command,
        dependencies.environment,
      );
      return workshopBrowserJsonResponse(begunImageUploadSchemaV1, result, {
        status: 201,
        headers: WORKSHOP_ASSET_NO_STORE_HEADERS,
      });
    } catch (error) {
      return reportAssetFailure(dependencies, request, error, 'begin_upload');
    }
  }
  return Object.freeze({ beginUpload });
}

export function createWorkshopAssetNormalizationHttpHandler(
  dependencies: WorkshopAssetNormalizationHandlerDependencies,
) {
  return async function normalizeUpload(
    request: Request,
    params: Promise<DynamicParameter>,
  ): Promise<Response> {
    const unavailable = disabled(dependencies);
    if (unavailable) return unavailable;
    const denied = guardBrowserMutation(request, dependencies, 'normalize_upload');
    if (denied) return denied;
    const parameters = await readParameters(
      params,
      uploadIntentParametersSchema,
    );
    if (!parameters) return workshopAssetError('NOT_FOUND', 404);
    if (!hasNoQueryParameters(request)) {
      return workshopAssetError('INVALID_REQUEST', 400);
    }
    const command = normalizeImageUploadCommandSchemaV1.parse({
      schemaVersion: 1,
      data: { uploadIntentId: parameters.uploadIntentId },
    });
    let operations: WorkshopImageNormalizationOperations;
    let admission: Awaited<ReturnType<
      WorkshopImageNormalizationOperations['authorizeNormalization']
    >>;
    try {
      operations = runWorkshopFailurePhaseSync('runtime_initialization', () => dependencies.getOperations());
      admission = await operations.authorizeNormalization(
        request,
        command,
        dependencies.environment,
      );
    } catch (error) {
      return reportAssetFailure(dependencies, request, error, 'normalize_upload');
    }

    const rejectAdmission = async (failure: Response | unknown): Promise<Response> => {
      try {
        await operations.rejectNormalization(
          request,
          command,
          dependencies.environment,
        );
      } catch (error) {
        return reportAssetFailure(
          dependencies,
          request,
          error,
          'reject_normalization',
        );
      }
      return failure instanceof Response
        ? failure
        : reportAssetFailure(dependencies, request, failure, 'normalize_upload');
    };

    const contentLength = parseExactContentLength(request);
    if (
      contentLength === null
      || request.headers.has('Transfer-Encoding')
      || ![null, 'identity'].includes(request.headers.get('Content-Encoding'))
    ) {
      return rejectAdmission(workshopAssetError('INVALID_REQUEST', 400));
    }
    if (contentLength > WORKSHOP_RAW_IMAGE_MAX_BYTES) {
      return rejectAdmission(workshopAssetError('PAYLOAD_TOO_LARGE', 413));
    }
    const mediaType = workshopSourceImageMediaTypeSchema.safeParse(
      request.headers.get('Content-Type'),
    );
    if (!mediaType.success) {
      return rejectAdmission(workshopAssetError('UNSUPPORTED_MEDIA_TYPE', 415));
    }
    if (
      contentLength !== admission.declaredByteLength
      || mediaType.data !== admission.declaredMediaType
    ) {
      return rejectAdmission(new WorkshopImageError(
        contentLength !== admission.declaredByteLength
          ? 'UPLOAD_DECLARED_SIZE_MISMATCH'
          : 'SOURCE_MEDIA_TYPE_MISMATCH',
        'The source body does not match its upload intent declaration',
      ));
    }

    let bytes: Uint8Array;
    try {
      bytes = await readExactNormalizationBody(
        request,
        contentLength,
        admission.uploadDeadlineAt,
        dependencies.now ?? (() => new Date()),
      );
    } catch (error) {
      return rejectAdmission(error);
    }

    try {
      const result = await operations.normalizeUpload(
        request,
        command,
        Object.freeze({ bytes, mediaType: mediaType.data }),
        dependencies.environment,
      );
      return workshopBrowserJsonResponse(normalizedImageUploadSchemaV1, result, {
        headers: WORKSHOP_ASSET_NO_STORE_HEADERS,
      });
    } catch (error) {
      return reportAssetFailure(dependencies, request, error, 'normalize_upload');
    }

  };
}

export function createWorkshopAssetAttachmentHttpHandlers(
  dependencies: WorkshopAssetAttachmentHandlerDependencies,
) {
  async function attachImage(
    request: Request,
    params: Promise<DynamicParameter>,
  ): Promise<Response> {
    const unavailable = disabled(dependencies);
    if (unavailable) return unavailable;
    const denied = guardBrowserMutation(request, dependencies, 'attach_image');
    if (denied) return denied;
    const parameters = await readParameters(
      params,
      uploadIntentParametersSchema,
    );
    if (!parameters) return workshopAssetError('NOT_FOUND', 404);
    const { uploadIntentId } = parameters;
    const parsed = await readCommand(
      request,
      attachNormalizedImageBodySchemaV1,
    );
    if (!parsed.ok) return parsed.response;
    const command = assembleCommand(
      attachNormalizedImageCommandSchemaV1,
      parsed.command,
      { uploadIntentId },
    );
    try {
      const operations = runWorkshopFailurePhaseSync('runtime_initialization', () => dependencies.getOperations());
      const result = await operations.attachImage(
        request,
        command,
        dependencies.environment,
      );
      return workshopBrowserJsonResponse(attachedNormalizedImageSchemaV1, result, {
        headers: WORKSHOP_ASSET_NO_STORE_HEADERS,
      });
    } catch (error) {
      return reportAssetFailure(dependencies, request, error, 'attach_image');
    }
  }

  async function cancelUpload(
    request: Request,
    params: Promise<DynamicParameter>,
  ): Promise<Response> {
    const unavailable = disabled(dependencies);
    if (unavailable) return unavailable;
    const denied = guardBrowserMutation(request, dependencies, 'cancel_upload');
    if (denied) return denied;
    const parameters = await readParameters(params, uploadIntentParametersSchema);
    if (!parameters) return workshopAssetError('NOT_FOUND', 404);
    const parsed = await readCommand(request, cancelImageUploadBodySchemaV1);
    if (!parsed.ok) return parsed.response;
    const command = assembleCommand(
      cancelImageUploadCommandSchemaV1,
      parsed.command,
      parameters,
    );
    try {
      const operations = runWorkshopFailurePhaseSync('runtime_initialization', () => dependencies.getOperations());
      const result = await operations.cancelUpload(
        request,
        command,
        dependencies.environment,
      );
      return workshopBrowserJsonResponse(cancelledImageUploadSchemaV1, result, {
        headers: WORKSHOP_ASSET_NO_STORE_HEADERS,
      });
    } catch (error) {
      return reportAssetFailure(dependencies, request, error, 'cancel_upload');
    }
  }

  return Object.freeze({ attachImage, cancelUpload });
}

export function createWorkshopAssetPreviewHttpHandlers(
  dependencies: WorkshopAssetPreviewHandlerDependencies,
) {
  async function getPrivatePreview(
    request: Request,
    params: Promise<DynamicParameter>,
  ): Promise<Response> {
    const unavailable = disabled(dependencies);
    if (unavailable) return unavailable;
    if (!hasNoQueryParameters(request)) {
      return workshopAssetError('INVALID_REQUEST', 400);
    }
    const parameters = await readParameters(
      params,
      privateObjectParametersSchema,
    );
    if (!parameters) return workshopAssetError('NOT_FOUND', 404);
    const { privateObjectId } = parameters;
    const command = getPrivateImagePreviewCommandSchemaV1.parse({
      schemaVersion: 1,
      data: { privateObjectId },
    });
    try {
      const rawPreview = await dependencies.getOperations().getPrivatePreview(
        request,
        command,
        dependencies.environment,
      );
      const parsedPreview = privatePreviewReadSchema.safeParse(rawPreview);
      if (!parsedPreview.success) {
        const parsedStream = privatePreviewStreamSchema.safeParse(rawPreview);
        if (parsedStream.success) {
          await parsedStream.data.stream.cancel().catch(() => undefined);
        }
        throw parsedPreview.error;
      }
      const preview = parsedPreview.data;
      return new Response(preview.stream, {
        headers: {
          ...PRIVATE_PREVIEW_HEADERS,
          'Content-Type': WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE,
          'Content-Length': String(preview.metadata.size),
          ETag: previewEtagHeader(preview.metadata.etag),
        },
      });
    } catch (error) {
      return reportAssetFailure(dependencies, request, error, 'get_private_preview');
    }
  }

  async function getDraftAssetPreview(
    request: Request,
    params: Promise<DynamicParameter>,
  ): Promise<Response> {
    const unavailable = disabled(dependencies);
    if (unavailable) return unavailable;
    if (
      request.method !== 'GET'
      || !hasNoQueryParameters(request)
      || !hasNoRequestBody(request)
    ) {
      return workshopAssetError('INVALID_REQUEST', 400);
    }
    const parameters = await readParameters(params, draftAssetParametersSchema);
    if (!parameters) return workshopAssetError('NOT_FOUND', 404);
    const command = getDraftAssetPreviewCommandSchemaV1.parse({
      schemaVersion: 1,
      data: parameters,
    });
    try {
      const rawPreview = await dependencies.getOperations().getDraftAssetPreview(
        request,
        command,
        dependencies.environment,
      );
      const parsedPreview = privatePreviewReadSchema.safeParse(rawPreview);
      if (!parsedPreview.success) {
        const parsedStream = privatePreviewStreamSchema.safeParse(rawPreview);
        if (parsedStream.success) {
          await parsedStream.data.stream.cancel().catch(() => undefined);
        }
        throw parsedPreview.error;
      }
      const preview = parsedPreview.data;
      return new Response(preview.stream, {
        headers: {
          ...PRIVATE_PREVIEW_HEADERS,
          'Content-Type': WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE,
          'Content-Length': String(preview.metadata.size),
          ETag: previewEtagHeader(preview.metadata.etag),
        },
      });
    } catch (error) {
      return reportAssetFailure(dependencies, request, error, 'get_draft_asset_preview');
    }
  }

  return Object.freeze({ getDraftAssetPreview, getPrivatePreview });
}
