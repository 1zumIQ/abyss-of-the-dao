import 'server-only';

import {
  WorkshopImageError,
  workshopImageErrorCodeSchema,
  type WorkshopImageErrorCode,
} from '@/modules/assets/domain';
import { WorkshopImageRequestProtocolError } from '@/modules/assets/server';
import { WorkshopIdentityError } from '@/modules/identity/domain';
import { WorkshopBlobProtocolError } from '@/platform/blob/server';
import { WORKSHOP_API_NO_STORE_HEADERS } from '@/app/workshop/api/_lib/http';
import { createEnvelopeSchema } from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

export const WORKSHOP_ASSET_HTTP_SCHEMA_VERSION = 1 as const;
export const WORKSHOP_ASSET_JSON_MAX_BYTES = 64 * 1024;

const transportErrorCodeSchema = z.enum([
  'INVALID_REQUEST',
  'PAYLOAD_TOO_LARGE',
  'UNSUPPORTED_MEDIA_TYPE',
  'AUTHENTICATION_REQUIRED',
  'FORBIDDEN',
  'NOT_FOUND',
  'SERVICE_UNAVAILABLE',
]);

const workshopAssetHttpErrorCodeSchema = z.union([
  transportErrorCodeSchema,
  workshopImageErrorCodeSchema,
]);

export const workshopAssetHttpErrorSchemaV1 = createEnvelopeSchema(
  WORKSHOP_ASSET_HTTP_SCHEMA_VERSION,
  z.strictObject({
    code: workshopAssetHttpErrorCodeSchema,
    message: z.string().min(1).max(256),
  }),
).strict();

export type WorkshopAssetHttpErrorCode = z.infer<
  typeof workshopAssetHttpErrorCodeSchema
>;

export const WORKSHOP_ASSET_NO_STORE_HEADERS = WORKSHOP_API_NO_STORE_HEADERS;

const imageErrorMessages: Readonly<Record<WorkshopImageErrorCode, string>> = Object.freeze({
  UPLOAD_INTENT_NOT_FOUND: 'The requested image upload does not exist',
  UPLOAD_INTENT_EXPIRED: 'The requested image upload has expired',
  UPLOAD_INTENT_STATE_CONFLICT: 'The image upload is not in the required state',
  UPLOAD_DECLARED_SIZE_MISMATCH: 'The uploaded image size does not match its declaration',
  PRIVATE_BLOB_QUOTA_EXCEEDED: 'The Workshop private image quota would be exceeded',
  QUARANTINE_OBJECT_NOT_FOUND: 'The uploaded source image is unavailable',
  SOURCE_SIZE_EXCEEDED: 'The source image is too large',
  SOURCE_MEDIA_TYPE_UNSUPPORTED: 'The source image type is not supported',
  SOURCE_MEDIA_TYPE_MISMATCH: 'The source image type does not match its bytes',
  SOURCE_ANIMATION_NOT_ALLOWED: 'Animated source images are not supported',
  SOURCE_DIMENSIONS_INVALID: 'The source image dimensions are invalid',
  SOURCE_PIXEL_LIMIT_EXCEEDED: 'The source image has too many pixels',
  SOURCE_EDGE_LIMIT_EXCEEDED: 'A source image edge is too large',
  SOURCE_DECODE_FAILED: 'The source image could not be decoded',
  NORMALIZED_SIZE_EXCEEDED: 'The normalized image is too large',
  NORMALIZATION_FAILED: 'The source image could not be normalized',
  PRIVATE_IMAGE_NOT_FOUND: 'The requested private image does not exist',
  PRIVATE_IMAGE_NOT_AVAILABLE: 'The requested private image is unavailable',
  ASSET_NOT_FOUND: 'The requested draft asset does not exist',
  ASSET_PATH_CONFLICT: 'The requested draft asset path is already in use',
  DRAFT_NOT_EDITABLE: 'The requested Workshop draft is not editable',
  DRAFT_REVISION_CONFLICT: 'The Workshop draft revision is stale',
});

const imageErrorStatuses: Readonly<Record<WorkshopImageErrorCode, number>> = Object.freeze({
  UPLOAD_INTENT_NOT_FOUND: 404,
  UPLOAD_INTENT_EXPIRED: 410,
  UPLOAD_INTENT_STATE_CONFLICT: 409,
  UPLOAD_DECLARED_SIZE_MISMATCH: 422,
  PRIVATE_BLOB_QUOTA_EXCEEDED: 413,
  QUARANTINE_OBJECT_NOT_FOUND: 404,
  SOURCE_SIZE_EXCEEDED: 413,
  SOURCE_MEDIA_TYPE_UNSUPPORTED: 415,
  SOURCE_MEDIA_TYPE_MISMATCH: 415,
  SOURCE_ANIMATION_NOT_ALLOWED: 422,
  SOURCE_DIMENSIONS_INVALID: 422,
  SOURCE_PIXEL_LIMIT_EXCEEDED: 422,
  SOURCE_EDGE_LIMIT_EXCEEDED: 422,
  SOURCE_DECODE_FAILED: 422,
  NORMALIZED_SIZE_EXCEEDED: 413,
  NORMALIZATION_FAILED: 422,
  PRIVATE_IMAGE_NOT_FOUND: 404,
  PRIVATE_IMAGE_NOT_AVAILABLE: 404,
  ASSET_NOT_FOUND: 404,
  ASSET_PATH_CONFLICT: 409,
  DRAFT_NOT_EDITABLE: 409,
  DRAFT_REVISION_CONFLICT: 409,
});

const transportMessages: Readonly<Record<
  z.infer<typeof transportErrorCodeSchema>,
  string
>> = Object.freeze({
  INVALID_REQUEST: 'The Workshop asset request is invalid',
  PAYLOAD_TOO_LARGE: 'The Workshop asset request is too large',
  UNSUPPORTED_MEDIA_TYPE: 'The Workshop asset request media type is not supported',
  AUTHENTICATION_REQUIRED: 'A verified Discord session is required',
  FORBIDDEN: 'The Workshop asset operation is not permitted',
  NOT_FOUND: 'The requested Workshop asset endpoint does not exist',
  SERVICE_UNAVAILABLE: 'The Workshop asset service is temporarily unavailable',
});

export function workshopAssetError(
  code: WorkshopAssetHttpErrorCode,
  status: number,
): Response {
  const message = workshopImageErrorCodeSchema.safeParse(code).success
    ? imageErrorMessages[code as WorkshopImageErrorCode]
    : transportMessages[code as keyof typeof transportMessages];
  return Response.json(workshopAssetHttpErrorSchemaV1.parse({
    schemaVersion: WORKSHOP_ASSET_HTTP_SCHEMA_VERSION,
    data: { code, message },
  }), {
    status,
    headers: WORKSHOP_ASSET_NO_STORE_HEADERS,
  });
}

export function mapWorkshopAssetError(error: unknown): Response {
  if (error instanceof WorkshopImageError) {
    return workshopAssetError(error.code, imageErrorStatuses[error.code]);
  }
  if (error instanceof WorkshopIdentityError) {
    if (error.code === 'AUTHENTICATION_REQUIRED') {
      return workshopAssetError('AUTHENTICATION_REQUIRED', 401);
    }
    if (error.code === 'PROFILE_BANNED' || error.code === 'FORBIDDEN') {
      return workshopAssetError('FORBIDDEN', 403);
    }
  }
  if (error instanceof WorkshopImageRequestProtocolError) {
    return workshopAssetError(
      error.boundary === 'request' ? 'INVALID_REQUEST' : 'SERVICE_UNAVAILABLE',
      error.boundary === 'request' ? 400 : 503,
    );
  }
  if (error instanceof WorkshopBlobProtocolError) {
    return workshopAssetError(
      error.boundary === 'request' ? 'INVALID_REQUEST' : 'SERVICE_UNAVAILABLE',
      error.boundary === 'request' ? 400 : 503,
    );
  }
  return workshopAssetError('SERVICE_UNAVAILABLE', 503);
}

export type ParsedWorkshopAssetJson<Value> =
  | Readonly<{ ok: true; value: Value }>
  | Readonly<{
    ok: false;
    code: Extract<
      WorkshopAssetHttpErrorCode,
      'INVALID_REQUEST' | 'PAYLOAD_TOO_LARGE' | 'UNSUPPORTED_MEDIA_TYPE'
    >;
    status: 400 | 413 | 415;
  }>;

function hasSupportedJsonContentType(value: string | null): boolean {
  if (!value) return false;
  const parts = value.split(';');
  if (parts.shift()?.trim().toLowerCase() !== 'application/json') return false;
  for (const parameter of parts) {
    const separator = parameter.indexOf('=');
    if (separator <= 0) return false;
    const name = parameter.slice(0, separator).trim().toLowerCase();
    const rawValue = parameter.slice(separator + 1).trim();
    const normalizedValue = rawValue.startsWith('"') && rawValue.endsWith('"')
      ? rawValue.slice(1, -1)
      : rawValue;
    if (name !== 'charset' || normalizedValue.toLowerCase() !== 'utf-8') return false;
  }
  return true;
}

function contentLengthExceedsLimit(value: string | null): boolean {
  if (!value || !/^\d+$/u.test(value.trim())) return false;
  try {
    return BigInt(value.trim()) > BigInt(WORKSHOP_ASSET_JSON_MAX_BYTES);
  } catch {
    return false;
  }
}

async function readBoundedBody(request: Request): Promise<Uint8Array | null | 'too-large'> {
  if (!request.body) return null;
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let byteLength = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      byteLength += value.byteLength;
      if (byteLength > WORKSHOP_ASSET_JSON_MAX_BYTES) {
        await reader.cancel().catch(() => undefined);
        return 'too-large';
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  if (byteLength === 0) return null;
  const body = new Uint8Array(byteLength);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return body;
}

export async function parseWorkshopAssetJson<Value>(
  request: Request,
  schema: z.ZodType<Value>,
): Promise<ParsedWorkshopAssetJson<Value>> {
  const contentEncoding = request.headers.get('content-encoding');
  if (contentEncoding !== null && contentEncoding.trim().toLowerCase() !== 'identity') {
    return { ok: false, code: 'UNSUPPORTED_MEDIA_TYPE', status: 415 };
  }
  if (!hasSupportedJsonContentType(request.headers.get('content-type'))) {
    return { ok: false, code: 'UNSUPPORTED_MEDIA_TYPE', status: 415 };
  }
  if (contentLengthExceedsLimit(request.headers.get('content-length'))) {
    return { ok: false, code: 'PAYLOAD_TOO_LARGE', status: 413 };
  }

  let body: Uint8Array | null | 'too-large';
  try {
    body = await readBoundedBody(request.clone());
  } catch {
    return { ok: false, code: 'INVALID_REQUEST', status: 400 };
  }
  if (body === 'too-large') {
    return { ok: false, code: 'PAYLOAD_TOO_LARGE', status: 413 };
  }
  if (!body) return { ok: false, code: 'INVALID_REQUEST', status: 400 };

  try {
    const parsed = schema.safeParse(
      JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(body)),
    );
    if (!parsed.success) {
      return { ok: false, code: 'INVALID_REQUEST', status: 400 };
    }
    return { ok: true, value: parsed.data };
  } catch {
    return { ok: false, code: 'INVALID_REQUEST', status: 400 };
  }
}

const emptyQueryParametersSchema = z.array(
  z.tuple([z.string(), z.string()]),
).max(0);

export function hasNoQueryParameters(request: Request): boolean {
  return emptyQueryParametersSchema.safeParse(
    Array.from(new URL(request.url).searchParams.entries()),
  ).success;
}
