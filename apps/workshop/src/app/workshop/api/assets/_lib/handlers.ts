import 'server-only';

import {
  WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES,
  WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE,
  attachNormalizedImageCommandSchemaV1,
  attachedNormalizedImageSchemaV1,
  beginImageUploadCommandSchemaV1,
  begunImageUploadSchemaV1,
  getPrivateImagePreviewCommandSchemaV1,
  normalizeImageUploadCommandSchemaV1,
  normalizedImageUploadSchemaV1,
  workshopImageUploadIntentIdSchema,
  workshopPrivateImageObjectIdSchema,
} from '@/modules/assets/domain';
import type { WorkshopImageAssetRequestService } from '@/modules/assets/server';
import { z } from 'zod';

import {
  WORKSHOP_ASSET_NO_STORE_HEADERS,
  hasNoQueryParameters,
  mapWorkshopAssetError,
  parseWorkshopAssetJson,
  workshopAssetError,
} from './http';

const uploadPathnameSchema = z.string().min(1).max(1_024).regex(/^[^\u0000\r\n]+$/u);
const uploadProtocolTextSchema = z.string().max(4_096);
const clientUploadBodyValidationSchema = z.discriminatedUnion('type', [
  z.strictObject({
    type: z.literal('blob.generate-client-token'),
    payload: z.strictObject({
      pathname: uploadPathnameSchema,
      clientPayload: uploadProtocolTextSchema.nullable(),
      multipart: z.boolean(),
    }),
  }),
  z.strictObject({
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
  }),
]);
// The Blob callback signature covers JSON.stringify(body), so validate the original
// object without rebuilding its property order before the SDK verifies the signature.
const clientUploadBodySchema = z.preprocess(
  (value) => ({ original: value, candidate: value }),
  z.strictObject({
    original: z.unknown(),
    candidate: clientUploadBodyValidationSchema,
  }),
).transform(({ original }) => original);

const clientUploadResultSchema = z.discriminatedUnion('type', [
  z.strictObject({
    type: z.literal('blob.generate-client-token'),
    clientToken: z.string().min(1).max(16_384),
  }),
  z.strictObject({
    type: z.literal('blob.upload-completed'),
    response: z.literal('ok'),
  }),
]);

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
    etag: z.string().min(1).max(1_024).regex(/^[!#-~]+$/u),
    size: z.number().int().positive().max(WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES).safe(),
  }).passthrough(),
}).passthrough();

const uploadIntentParametersSchema = z.strictObject({
  uploadIntentId: workshopImageUploadIntentIdSchema,
});
const privateObjectParametersSchema = z.strictObject({
  privateObjectId: workshopPrivateImageObjectIdSchema,
});

const PRIVATE_PREVIEW_HEADERS = Object.freeze({
  ...WORKSHOP_ASSET_NO_STORE_HEADERS,
  'Content-Security-Policy': "default-src 'none'; sandbox",
  'Cross-Origin-Resource-Policy': 'same-origin',
} satisfies Readonly<Record<string, string>>);

type DynamicParameter = Readonly<Record<string, string>>;
export type WorkshopAssetHandlerDependencies = Readonly<{
  getRequestService: () => WorkshopImageAssetRequestService;
  environment: Readonly<Record<string, string | undefined>>;
}>;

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
  const body = await parseWorkshopAssetJson(request, schema);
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

export function createWorkshopAssetHttpHandlers(
  dependencies: WorkshopAssetHandlerDependencies,
) {
  function disabled(): Response | null {
    return isWorkshopEnabled(dependencies.environment)
      ? null
      : workshopAssetError('NOT_FOUND', 404);
  }

  async function beginUpload(request: Request): Promise<Response> {
    const unavailable = disabled();
    if (unavailable) return unavailable;
    const parsed = await readCommand(request, beginImageUploadCommandSchemaV1);
    if (!parsed.ok) return parsed.response;
    try {
      const result = await dependencies.getRequestService().beginUpload(
        request,
        parsed.command,
        dependencies.environment,
      );
      return Response.json(begunImageUploadSchemaV1.parse(result), {
        status: 201,
        headers: WORKSHOP_ASSET_NO_STORE_HEADERS,
      });
    } catch (error) {
      return mapWorkshopAssetError(error);
    }
  }

  async function handleUpload(request: Request): Promise<Response> {
    const unavailable = disabled();
    if (unavailable) return unavailable;
    if (!hasNoQueryParameters(request)) {
      return workshopAssetError('INVALID_REQUEST', 400);
    }
    const body = await parseWorkshopAssetJson(request, clientUploadBodySchema);
    if (!body.ok) return workshopAssetError(body.code, body.status);
    try {
      const result = await dependencies.getRequestService().handleUpload(
        request,
        body.value,
        dependencies.environment,
      );
      return Response.json(clientUploadResultSchema.parse(result), {
        headers: WORKSHOP_ASSET_NO_STORE_HEADERS,
      });
    } catch (error) {
      return mapWorkshopAssetError(error);
    }
  }

  async function normalizeUpload(
    request: Request,
    params: Promise<DynamicParameter>,
  ): Promise<Response> {
    const unavailable = disabled();
    if (unavailable) return unavailable;
    const parameters = await readParameters(
      params,
      uploadIntentParametersSchema,
    );
    if (!parameters) return workshopAssetError('NOT_FOUND', 404);
    const { uploadIntentId } = parameters;
    const parsed = await readCommand(request, normalizeImageUploadCommandSchemaV1);
    if (!parsed.ok) return parsed.response;
    if (parsed.command.data.uploadIntentId !== uploadIntentId) {
      return workshopAssetError('INVALID_REQUEST', 400);
    }
    try {
      const result = await dependencies.getRequestService().normalizeUpload(
        request,
        parsed.command,
        dependencies.environment,
      );
      return Response.json(normalizedImageUploadSchemaV1.parse(result), {
        headers: WORKSHOP_ASSET_NO_STORE_HEADERS,
      });
    } catch (error) {
      return mapWorkshopAssetError(error);
    }
  }

  async function attachImage(
    request: Request,
    params: Promise<DynamicParameter>,
  ): Promise<Response> {
    const unavailable = disabled();
    if (unavailable) return unavailable;
    const parameters = await readParameters(
      params,
      uploadIntentParametersSchema,
    );
    if (!parameters) return workshopAssetError('NOT_FOUND', 404);
    const { uploadIntentId } = parameters;
    const parsed = await readCommand(request, attachNormalizedImageCommandSchemaV1);
    if (!parsed.ok) return parsed.response;
    if (parsed.command.data.uploadIntentId !== uploadIntentId) {
      return workshopAssetError('INVALID_REQUEST', 400);
    }
    try {
      const result = await dependencies.getRequestService().attachImage(
        request,
        parsed.command,
        dependencies.environment,
      );
      return Response.json(attachedNormalizedImageSchemaV1.parse(result), {
        headers: WORKSHOP_ASSET_NO_STORE_HEADERS,
      });
    } catch (error) {
      return mapWorkshopAssetError(error);
    }
  }

  async function getPrivatePreview(
    request: Request,
    params: Promise<DynamicParameter>,
  ): Promise<Response> {
    const unavailable = disabled();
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
      const rawPreview = await dependencies.getRequestService().getPreview(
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
          ETag: `"${preview.metadata.etag}"`,
        },
      });
    } catch (error) {
      return mapWorkshopAssetError(error);
    }
  }

  return Object.freeze({
    beginUpload,
    handleUpload,
    normalizeUpload,
    attachImage,
    getPrivatePreview,
  });
}
