import 'server-only';

import { evaluateWorkshopBrowserMutation } from '@/app/workshop/api/_lib/browser-mutation';
import {
  WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES,
  WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE,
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
  normalizeImageUploadBodySchemaV1,
  normalizeImageUploadCommandSchemaV1,
  normalizedImageUploadSchemaV1,
  workshopImageUploadIntentIdSchema,
  workshopPrivateImageObjectIdSchema,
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

import {
  WORKSHOP_ASSET_NO_STORE_HEADERS,
  WORKSHOP_ASSET_PREVIEW_CACHE_HEADERS,
  hasNoQueryParameters,
  projectWorkshopAssetError,
  workshopAssetError,
} from './http';

const uploadPathnameSchema = z.string().min(1).max(1_024).regex(/^[^\u0000\r\n]+$/u);
const uploadProtocolTextSchema = z.string().max(4_096);
const generateClientTokenBodyValidationSchema = z.strictObject({
  type: z.literal('blob.generate-client-token'),
  payload: z.strictObject({
    pathname: uploadPathnameSchema,
    clientPayload: uploadProtocolTextSchema.nullable(),
    multipart: z.boolean(),
    contentType: z.string().min(1).max(255).optional(),
  }),
});
const uploadCompletedBodyValidationSchema = z.strictObject({
  type: z.literal('blob.upload-completed'),
  payload: z.strictObject({
    blob: z.strictObject({
      pathname: uploadPathnameSchema,
      url: z.url(),
      downloadUrl: z.url(),
      contentType: z.string().min(1).max(255),
      contentDisposition: z.string().min(1).max(1_024),
      etag: z.string().min(1).max(1_024),
    }),
    tokenPayload: uploadProtocolTextSchema.min(1),
  }),
});
// The Blob callback signature covers JSON.stringify(body), so validate the original
// object without rebuilding its property order before the SDK verifies the signature.
const generateClientTokenBodySchema = z.preprocess(
  (value) => ({ original: value, candidate: value }),
  z.strictObject({
    original: z.unknown(),
    candidate: generateClientTokenBodyValidationSchema,
  }),
).transform(({ original }) => original);
const uploadCompletedBodySchema = z.preprocess(
  (value) => ({ original: value, candidate: value }),
  z.strictObject({
    original: z.unknown(),
    candidate: uploadCompletedBodyValidationSchema,
  }),
).transform(({ original }) => original);

const generateClientTokenResultSchema = z.strictObject({
  type: z.literal('blob.generate-client-token'),
  clientToken: z.string().min(1).max(16_384),
});
const uploadCompletedResultSchema = z.strictObject({
  type: z.literal('blob.upload-completed'),
  response: z.literal('ok'),
});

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
): Response | null {
  const result = evaluateWorkshopBrowserMutation(
    request,
    dependencies.environment,
  );
  if (result.ok) return null;
  return result.reason === 'CONFIGURATION_INVALID'
    ? workshopAssetError('SERVICE_UNAVAILABLE', 503)
    : workshopAssetError('FORBIDDEN', 403);
}

export function createWorkshopAssetUploadHttpHandlers(
  dependencies: WorkshopAssetUploadHandlerDependencies,
) {

  async function beginUpload(request: Request): Promise<Response> {
    const unavailable = disabled(dependencies);
    if (unavailable) return unavailable;
    const denied = guardBrowserMutation(request, dependencies);
    if (denied) return denied;
    const parsed = await readCommand(request, beginImageUploadCommandCodec.decodedSchema);
    if (!parsed.ok) return parsed.response;
    try {
      const result = await dependencies.getOperations().beginUpload(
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

  async function generateUploadToken(request: Request): Promise<Response> {
    const unavailable = disabled(dependencies);
    if (unavailable) return unavailable;
    if (!hasNoQueryParameters(request)) {
      return workshopAssetError('INVALID_REQUEST', 400);
    }
    const body = await parseWorkshopJson(
      request,
      generateClientTokenBodySchema,
    );
    if (!body.ok) return workshopAssetError(body.code, body.status);
    try {
      const result = await dependencies.getOperations().generateUploadToken(
        request,
        body.value,
        dependencies.environment,
      );
      return workshopBrowserJsonResponse(generateClientTokenResultSchema, result, {
        headers: WORKSHOP_ASSET_NO_STORE_HEADERS,
      });
    } catch (error) {
      return reportAssetFailure(dependencies, request, error, 'generate_upload_token');
    }
  }

  async function completeUpload(request: Request): Promise<Response> {
    const unavailable = disabled(dependencies);
    if (unavailable) return unavailable;
    if (!hasNoQueryParameters(request)) {
      return workshopAssetError('INVALID_REQUEST', 400);
    }
    const body = await parseWorkshopJson(request, uploadCompletedBodySchema);
    if (!body.ok) return workshopAssetError(body.code, body.status);
    try {
      const result = await dependencies.getOperations().completeUpload(
        request,
        body.value,
      );
      return workshopBrowserJsonResponse(uploadCompletedResultSchema, result, {
        headers: WORKSHOP_ASSET_NO_STORE_HEADERS,
      });
    } catch (error) {
      return reportAssetFailure(dependencies, request, error, 'complete_upload');
    }
  }

  return Object.freeze({ beginUpload, generateUploadToken, completeUpload });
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
    const denied = guardBrowserMutation(request, dependencies);
    if (denied) return denied;
    const parameters = await readParameters(
      params,
      uploadIntentParametersSchema,
    );
    if (!parameters) return workshopAssetError('NOT_FOUND', 404);
    const { uploadIntentId } = parameters;
    const parsed = await readCommand(
      request,
      normalizeImageUploadBodySchemaV1,
    );
    if (!parsed.ok) return parsed.response;
    const command = assembleCommand(
      normalizeImageUploadCommandSchemaV1,
      parsed.command,
      { uploadIntentId },
    );
    try {
      const result = await dependencies.getOperations().normalizeUpload(
        request,
        command,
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
    const denied = guardBrowserMutation(request, dependencies);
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
      const result = await dependencies.getOperations().attachImage(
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
    const denied = guardBrowserMutation(request, dependencies);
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
      const result = await dependencies.getOperations().cancelUpload(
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
