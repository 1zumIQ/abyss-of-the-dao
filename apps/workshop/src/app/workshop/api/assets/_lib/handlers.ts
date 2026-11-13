import 'server-only';

import { rejectWorkshopBrowserMutation } from '@/app/workshop/api/_lib/browser-mutation';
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
} from '@daoyuan/domain/assets';
import type {
  WorkshopImageAttachmentOperations,
} from '@daoyuan/assets/server/attachment-operations';
import type {
  WorkshopImageNormalizationOperations,
  WorkshopImageSourceUpload,
} from '@daoyuan/assets/server/normalization-operations';
import type {
  WorkshopImagePreviewOperations,
} from '@daoyuan/assets/server/preview-operations';
import type {
  WorkshopImageUploadOperations,
} from '@daoyuan/assets/server/upload-operations';
import type {
  WorkshopEntryContentOperations,
  WorkshopEntryContentUpload,
} from '@daoyuan/assets/server/entry-content-operations';
import {
  attachEntryContentBodySchemaV1,
  attachEntryContentCommandSchemaV1,
  attachedEntryContentSchemaV1,
  beginEntryContentUploadCommandCodec,
  begunEntryContentUploadSchemaV1,
  uploadEntryContentCommandSchemaV1,
  uploadedEntryContentSchemaV1,
} from '@daoyuan/domain/assets/entry-content';
import {
  WORKSHOP_ENTRY_CONTENT_MAX_BYTES,
  WORKSHOP_ENTRY_CONTENT_MEDIA_TYPE,
} from '@daoyuan/domain/entry-content/resource';
import { assetIdSchema } from '@daoyuan/domain/mod-content';
import { workshopBrowserJsonResponse } from '@daoyuan/workshop-client/server/browser-json';
import {
  WORKSHOP_API_NO_STORE_HEADERS,
  WORKSHOP_API_RESPONSE_SECURITY_HEADERS,
  hasNoRequestBody,
  parseWorkshopJson,
  readWorkshopRouteParameters,
} from '@/app/workshop/api/_lib/http';
import { z } from 'zod';
import type { WorkshopHttpFailureReporter } from '@daoyuan/workshop-observability/failure';
import { reportWorkshopHttpFailure } from '@daoyuan/workshop-observability/failure';
import { runFailurePhaseSync } from '@daoyuan/monitoring/failure-phase';

import {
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
  contentVersion: z.string().regex(/^[0-9a-f]{64}$/u),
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

/** Streams a validated private image; an invalid read is cancelled and thrown. */
async function privatePreviewResponse(rawPreview: unknown): Promise<Response> {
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
}

type DynamicParameter = Readonly<Record<string, string>>;
type WorkshopAssetHandlerDependencies<Operations> = Readonly<{
  environment: Readonly<Record<string, string | undefined>>;
  reportFailure?: WorkshopHttpFailureReporter;
  /** Runs once, on the first request that passes the zone, origin and request checks. */
  createOperations: () => Operations;
}>;

/** Composes operations lazily, so rejected requests never resolve provider configuration. */
function lazyOperations<Operations>(
  dependencies: WorkshopAssetHandlerDependencies<Operations>,
): () => Operations {
  let operations: Operations | undefined;
  return () => operations ??= runFailurePhaseSync(
    'runtime_initialization',
    dependencies.createOperations,
  );
}

function reportAssetFailure(
  dependencies: WorkshopAssetHandlerDependencies<unknown>,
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

function disabled(dependencies: WorkshopAssetHandlerDependencies<unknown>): Response | null {
  return isWorkshopEnabled(dependencies.environment)
    ? null
    : workshopAssetError('NOT_FOUND', 404);
}

function guardBrowserMutation(
  request: Request,
  dependencies: WorkshopAssetHandlerDependencies<unknown>,
  operation: string,
): Response | null {
  return rejectWorkshopBrowserMutation(
    request, dependencies.environment, 'assets', operation,
    workshopAssetError,
  );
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

async function readExactBody(
  request: Request,
  expectedByteLength: number,
  signal: AbortSignal,
): Promise<Uint8Array> {
  if (request.body === null) {
    throw new WorkshopImageError(
      'UPLOAD_DECLARED_SIZE_MISMATCH',
      'The image upload body is missing',
    );
  }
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

/** An unusable binary request frame, answered with its fixed asset error. */
class WorkshopAssetFramingRejection extends Error {
  constructor(readonly response: Response, options?: ErrorOptions) {
    super('The Workshop asset request frame was rejected', options);
  }
}

/** Describes the request body as an identity-encoded, length-delimited image source. */
function openRequestImageSource(request: Request): WorkshopImageSourceUpload {
  const contentLength = parseExactContentLength(request);
  if (
    contentLength === null
    || request.headers.has('Transfer-Encoding')
    || ![null, 'identity'].includes(request.headers.get('Content-Encoding'))
  ) {
    throw new WorkshopAssetFramingRejection(workshopAssetError('INVALID_REQUEST', 400));
  }
  if (contentLength > WORKSHOP_RAW_IMAGE_MAX_BYTES) {
    throw new WorkshopAssetFramingRejection(workshopAssetError('PAYLOAD_TOO_LARGE', 413));
  }
  const mediaType = workshopSourceImageMediaTypeSchema.safeParse(
    request.headers.get('Content-Type'),
  );
  if (!mediaType.success) {
    throw new WorkshopAssetFramingRejection(
      workshopAssetError('UNSUPPORTED_MEDIA_TYPE', 415),
    );
  }
  return Object.freeze({
    byteLength: contentLength,
    mediaType: mediaType.data,
    readBytes: signal => readExactBody(request, contentLength, signal),
  });
}

export function createWorkshopAssetUploadHttpHandlers(
  dependencies: WorkshopAssetHandlerDependencies<WorkshopImageUploadOperations>,
) {
  const operations = lazyOperations(dependencies);
  async function beginUpload(request: Request): Promise<Response> {
    const unavailable = disabled(dependencies);
    if (unavailable) return unavailable;
    const denied = guardBrowserMutation(request, dependencies, 'begin_upload');
    if (denied) return denied;
    const parsed = await readCommand(request, beginImageUploadCommandCodec.decodedSchema);
    if (!parsed.ok) return parsed.response;
    try {
      const result = await operations().beginUpload(
        request,
        parsed.command,
        dependencies.environment,
      );
      return workshopBrowserJsonResponse(begunImageUploadSchemaV1, result, {
        status: 201,
        headers: WORKSHOP_API_NO_STORE_HEADERS,
      });
    } catch (error) {
      return reportAssetFailure(dependencies, request, error, 'begin_upload');
    }
  }
  return Object.freeze({ beginUpload });
}

export function createWorkshopAssetNormalizationHttpHandler(
  dependencies: WorkshopAssetHandlerDependencies<WorkshopImageNormalizationOperations>,
) {
  const operations = lazyOperations(dependencies);
  return async function normalizeUpload(
    request: Request,
    params: Promise<DynamicParameter>,
  ): Promise<Response> {
    const unavailable = disabled(dependencies);
    if (unavailable) return unavailable;
    const denied = guardBrowserMutation(request, dependencies, 'normalize_upload');
    if (denied) return denied;
    const parameters = await readWorkshopRouteParameters(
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
    try {
      const result = await operations().normalizeUpload(
        request,
        command,
        () => openRequestImageSource(request),
        dependencies.environment,
      );
      return workshopBrowserJsonResponse(normalizedImageUploadSchemaV1, result, {
        headers: WORKSHOP_API_NO_STORE_HEADERS,
      });
    } catch (error) {
      if (error instanceof WorkshopAssetFramingRejection) return error.response;
      return reportAssetFailure(dependencies, request, error, 'normalize_upload');
    }
  };
}

export function createWorkshopAssetAttachmentHttpHandlers(
  dependencies: WorkshopAssetHandlerDependencies<WorkshopImageAttachmentOperations>,
) {
  const operations = lazyOperations(dependencies);
  async function attachImage(
    request: Request,
    params: Promise<DynamicParameter>,
  ): Promise<Response> {
    const unavailable = disabled(dependencies);
    if (unavailable) return unavailable;
    const denied = guardBrowserMutation(request, dependencies, 'attach_image');
    if (denied) return denied;
    const parameters = await readWorkshopRouteParameters(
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
      const result = await operations().attachImage(
        request,
        command,
        dependencies.environment,
      );
      return workshopBrowserJsonResponse(attachedNormalizedImageSchemaV1, result, {
        headers: WORKSHOP_API_NO_STORE_HEADERS,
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
    const parameters = await readWorkshopRouteParameters(params, uploadIntentParametersSchema);
    if (!parameters) return workshopAssetError('NOT_FOUND', 404);
    const parsed = await readCommand(request, cancelImageUploadBodySchemaV1);
    if (!parsed.ok) return parsed.response;
    const command = assembleCommand(
      cancelImageUploadCommandSchemaV1,
      parsed.command,
      parameters,
    );
    try {
      const result = await operations().cancelUpload(
        request,
        command,
        dependencies.environment,
      );
      return workshopBrowserJsonResponse(cancelledImageUploadSchemaV1, result, {
        headers: WORKSHOP_API_NO_STORE_HEADERS,
      });
    } catch (error) {
      return reportAssetFailure(dependencies, request, error, 'cancel_upload');
    }
  }

  return Object.freeze({ attachImage, cancelUpload });
}

export function createWorkshopAssetPreviewHttpHandlers(
  dependencies: WorkshopAssetHandlerDependencies<WorkshopImagePreviewOperations>,
) {
  const operations = lazyOperations(dependencies);
  async function getPrivatePreview(
    request: Request,
    params: Promise<DynamicParameter>,
  ): Promise<Response> {
    const unavailable = disabled(dependencies);
    if (unavailable) return unavailable;
    if (!hasNoQueryParameters(request)) {
      return workshopAssetError('INVALID_REQUEST', 400);
    }
    const parameters = await readWorkshopRouteParameters(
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
      const rawPreview = await operations().getPrivatePreview(
        request,
        command,
        dependencies.environment,
      );
      return await privatePreviewResponse(rawPreview);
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
    const parameters = await readWorkshopRouteParameters(params, draftAssetParametersSchema);
    if (!parameters) return workshopAssetError('NOT_FOUND', 404);
    const command = getDraftAssetPreviewCommandSchemaV1.parse({
      schemaVersion: 1,
      data: parameters,
    });
    try {
      const rawPreview = await operations().getDraftAssetPreview(
        request,
        command,
        dependencies.environment,
      );
      return await privatePreviewResponse(rawPreview);
    } catch (error) {
      return reportAssetFailure(dependencies, request, error, 'get_draft_asset_preview');
    }
  }

  return Object.freeze({ getDraftAssetPreview, getPrivatePreview });
}

/** Describes the request body as an identity-encoded, length-delimited JSON resource. */
function openRequestEntryContent(request: Request): WorkshopEntryContentUpload {
  const contentLength = parseExactContentLength(request);
  if (
    contentLength === null
    || request.headers.has('Transfer-Encoding')
    || ![null, 'identity'].includes(request.headers.get('Content-Encoding'))
  ) {
    throw new WorkshopAssetFramingRejection(workshopAssetError('INVALID_REQUEST', 400));
  }
  if (contentLength > WORKSHOP_ENTRY_CONTENT_MAX_BYTES) {
    throw new WorkshopAssetFramingRejection(workshopAssetError('PAYLOAD_TOO_LARGE', 413));
  }
  const mediaType = request.headers.get('Content-Type')?.split(';', 1)[0]?.trim().toLowerCase();
  if (mediaType !== WORKSHOP_ENTRY_CONTENT_MEDIA_TYPE) {
    throw new WorkshopAssetFramingRejection(workshopAssetError('UNSUPPORTED_MEDIA_TYPE', 415));
  }
  return Object.freeze({
    byteLength: contentLength,
    readBytes: signal => readExactBody(request, contentLength, signal),
  });
}

/** Regex/script resource upload: begin an intent, PUT one native object, attach it to an entry. */
export function createWorkshopEntryContentHttpHandlers(
  dependencies: WorkshopAssetHandlerDependencies<WorkshopEntryContentOperations>,
) {
  const operations = lazyOperations(dependencies);

  async function beginUpload(request: Request): Promise<Response> {
    const unavailable = disabled(dependencies);
    if (unavailable) return unavailable;
    const denied = guardBrowserMutation(request, dependencies, 'begin_entry_content_upload');
    if (denied) return denied;
    const parsed = await readCommand(request, beginEntryContentUploadCommandCodec.decodedSchema);
    if (!parsed.ok) return parsed.response;
    try {
      const result = await operations().beginUpload(request, parsed.command, dependencies.environment);
      return workshopBrowserJsonResponse(begunEntryContentUploadSchemaV1, result, {
        status: 201,
        headers: WORKSHOP_API_NO_STORE_HEADERS,
      });
    } catch (error) {
      return reportAssetFailure(dependencies, request, error, 'begin_entry_content_upload');
    }
  }

  async function uploadContent(
    request: Request,
    params: Promise<DynamicParameter>,
  ): Promise<Response> {
    const unavailable = disabled(dependencies);
    if (unavailable) return unavailable;
    const denied = guardBrowserMutation(request, dependencies, 'upload_entry_content');
    if (denied) return denied;
    const parameters = await readWorkshopRouteParameters(params, uploadIntentParametersSchema);
    if (!parameters) return workshopAssetError('NOT_FOUND', 404);
    if (!hasNoQueryParameters(request)) return workshopAssetError('INVALID_REQUEST', 400);
    const command = uploadEntryContentCommandSchemaV1.parse({
      schemaVersion: 1,
      data: { uploadIntentId: parameters.uploadIntentId },
    });
    try {
      const result = await operations().uploadContent(
        request,
        command,
        () => openRequestEntryContent(request),
        dependencies.environment,
      );
      return workshopBrowserJsonResponse(uploadedEntryContentSchemaV1, result, {
        headers: WORKSHOP_API_NO_STORE_HEADERS,
      });
    } catch (error) {
      if (error instanceof WorkshopAssetFramingRejection) return error.response;
      return reportAssetFailure(dependencies, request, error, 'upload_entry_content');
    }
  }

  async function attachContent(
    request: Request,
    params: Promise<DynamicParameter>,
  ): Promise<Response> {
    const unavailable = disabled(dependencies);
    if (unavailable) return unavailable;
    const denied = guardBrowserMutation(request, dependencies, 'attach_entry_content');
    if (denied) return denied;
    const parameters = await readWorkshopRouteParameters(params, uploadIntentParametersSchema);
    if (!parameters) return workshopAssetError('NOT_FOUND', 404);
    const parsed = await readCommand(request, attachEntryContentBodySchemaV1);
    if (!parsed.ok) return parsed.response;
    const command = assembleCommand(attachEntryContentCommandSchemaV1, parsed.command, parameters);
    try {
      const result = await operations().attachContent(request, command, dependencies.environment);
      return workshopBrowserJsonResponse(attachedEntryContentSchemaV1, result, {
        headers: WORKSHOP_API_NO_STORE_HEADERS,
      });
    } catch (error) {
      return reportAssetFailure(dependencies, request, error, 'attach_entry_content');
    }
  }

  return Object.freeze({ attachContent, beginUpload, uploadContent });
}
