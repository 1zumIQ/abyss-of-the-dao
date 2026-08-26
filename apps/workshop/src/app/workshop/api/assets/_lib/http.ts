import 'server-only';

import {
  isAuthenticWorkshopImageError,
  workshopImageErrorCodeSchema,
  workshopImageFailurePhaseSchema,
  workshopImageProviderFailureReasonSchema,
  type WorkshopImageErrorCode,
} from '@/modules/assets/domain';
import {
  isAuthenticWorkshopImageRequestProtocolError,
} from '@/modules/assets/server/upload-operations';
import {
  isAuthenticWorkshopImageUploadConfigurationError,
} from '@/modules/assets/server/upload-configuration';
import {
  isAuthenticWorkshopIdentityError,
  workshopIdentityErrorCodeSchema,
} from '@/modules/identity/domain';
import {
  isAuthenticWorkshopBlobProviderConfigurationError,
  isAuthenticWorkshopBlobProtocolError,
} from '@/platform/blob/server/errors';
import {
  isAuthenticWorkshopBlobProviderRuntimeConfigurationError,
} from '#workshop/provider/blob-config';
import {
  isAuthenticWorkshopDatabaseConfigurationError,
} from '@/platform/database/contract';
import {
  isAuthenticWorkshopIdentityKeyConfigurationError,
} from '@/modules/identity/server/config';
import { workshopBrowserJsonResponse } from '@/platform/browser-json';
import {
  WORKSHOP_API_NO_STORE_HEADERS,
  hasNoQueryParameters,
} from '@/app/workshop/api/_lib/http';
import { createWorkshopProviderCacheHeaders } from '#workshop/provider/cache-headers';
import { createEnvelopeSchema } from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';
import {
  sanitizedWorkshopErrorSchema,
  type SanitizedWorkshopError,
  type WorkshopHttpFailureOutcome,
} from '@/platform/observability';

export const WORKSHOP_ASSET_HTTP_SCHEMA_VERSION = 1 as const;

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
  z.object({
    code: workshopAssetHttpErrorCodeSchema,
    message: z.string().min(1).max(256),
  }),
);

export type WorkshopAssetHttpErrorCode = z.infer<
  typeof workshopAssetHttpErrorCodeSchema
>;

export const WORKSHOP_ASSET_NO_STORE_HEADERS = WORKSHOP_API_NO_STORE_HEADERS;

// Private image previews address immutable normalized bytes, and Draft asset
// preview URLs carry the asset blobId as a content version, so both are safe
// to cache in the session-gated browser while CDN caching stays disabled.
export const WORKSHOP_ASSET_PREVIEW_CACHE_HEADERS = Object.freeze({
  'Cache-Control': 'private, max-age=31536000, immutable',
  ...createWorkshopProviderCacheHeaders('no-store'),
} satisfies Readonly<Record<string, string>>);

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
  NORMALIZATION_CAPACITY_EXCEEDED: 'Image normalization is busy; retry shortly',
  NORMALIZATION_FAILED: 'The source image could not be normalized',
  NORMALIZATION_PROVIDER_UNAVAILABLE: 'Image normalization provider is temporarily unavailable',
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
  NORMALIZATION_CAPACITY_EXCEEDED: 429,
  NORMALIZATION_FAILED: 422,
  NORMALIZATION_PROVIDER_UNAVAILABLE: 503,
  PRIVATE_IMAGE_NOT_FOUND: 404,
  PRIVATE_IMAGE_NOT_AVAILABLE: 404,
  ASSET_NOT_FOUND: 404,
  ASSET_PATH_CONFLICT: 409,
  DRAFT_NOT_EDITABLE: 409,
  DRAFT_REVISION_CONFLICT: 409,
});

const protocolBoundarySchema = z.enum(['request', 'policy', 'provider']);
const deploymentEnvironmentSchema = z.enum(['preview', 'production']);
const assetConfigurationVariableSchema = z.enum([
  'PUBLIC_SITE_ORIGIN',
  'DAOYUAN_ENVIRONMENT',
  'DAOYUAN_WORKSHOP_PUBLIC_BLOB_ORIGIN',
  'DAOYUAN_WORKSHOP_R2_ACCOUNT_ID',
  'DAOYUAN_WORKSHOP_R2_ACCESS_KEY_ID',
  'DAOYUAN_WORKSHOP_R2_SECRET_ACCESS_KEY',
  'DAOYUAN_WORKSHOP_UPLOAD_CALLBACK_HMAC_KEY',
  'VERCEL_ENV',
  'BLOB_PUBLIC_WORKSHOP_READ_WRITE_TOKEN',
  'BLOB_PRIVATE_WORKSHOP_READ_WRITE_TOKEN',
  'BLOB_PUBLIC_WORKSHOP_PREVIEW_READ_WRITE_TOKEN',
  'BLOB_PRIVATE_WORKSHOP_PREVIEW_READ_WRITE_TOKEN',
  'STORAGE_PREVIEW_DATABASE_URL',
  'STORAGE_PROD_DATABASE_URL',
  'WORKSHOP_DATABASE',
]);
const identityConfigurationVariableSchema = z.enum([
  'DAOYUAN_WORKSHOP_DISCORD_SUBJECT_HMAC_KEYRING',
  'DAOYUAN_WORKSHOP_PUBLISHER_HMAC_KEY',
]);
const unknownAssetFailure = Object.freeze({
  kind: 'UnknownFailure',
} satisfies SanitizedWorkshopError);

type ProjectedAssetFailure = Readonly<{
  code: WorkshopAssetHttpErrorCode;
  status: number;
  error: SanitizedWorkshopError;
}>;

function parseAssetProjection(value: unknown): SanitizedWorkshopError {
  const parsed = sanitizedWorkshopErrorSchema.safeParse(value);
  return parsed.success ? Object.freeze(parsed.data) : unknownAssetFailure;
}

function projectKnownWorkshopAssetFailure(error: unknown): ProjectedAssetFailure {
  try {
    if (isAuthenticWorkshopImageError(error)) {
      const parsedCode = workshopImageErrorCodeSchema.safeParse(error.code);
      if (!parsedCode.success) throw new Error('Invalid image error projection');
      const parsedPhase = workshopImageFailurePhaseSchema.safeParse(error.phase);
      const parsedReason = workshopImageProviderFailureReasonSchema.safeParse(error.reason);
      return Object.freeze({
        code: parsedCode.data,
        status: imageErrorStatuses[parsedCode.data],
        error: parseAssetProjection({
          kind: 'WorkshopImageError',
          code: parsedCode.data,
          ...(parsedPhase.success ? { phase: parsedPhase.data } : {}),
          ...(parsedReason.success ? { reason: parsedReason.data } : {}),
        }),
      });
    }
    if (isAuthenticWorkshopIdentityError(error)) {
      const parsedCode = workshopIdentityErrorCodeSchema.safeParse(error.code);
      if (!parsedCode.success) throw new Error('Invalid identity error projection');
      const response = parsedCode.data === 'AUTHENTICATION_REQUIRED'
        ? { code: 'AUTHENTICATION_REQUIRED' as const, status: 401 }
        : parsedCode.data === 'PROFILE_BANNED' || parsedCode.data === 'FORBIDDEN'
          ? { code: 'FORBIDDEN' as const, status: 403 }
          : { code: 'SERVICE_UNAVAILABLE' as const, status: 503 };
      return Object.freeze({
        ...response,
        error: parseAssetProjection({
          kind: 'WorkshopIdentityError',
          code: parsedCode.data,
        }),
      });
    }
    if (isAuthenticWorkshopImageRequestProtocolError(error)) {
      const boundary = protocolBoundarySchema.safeParse(error.boundary);
      if (!boundary.success || boundary.data === 'provider') {
        throw new Error('Invalid image protocol projection');
      }
      return Object.freeze({
        code: boundary.data === 'request' ? 'INVALID_REQUEST' : 'SERVICE_UNAVAILABLE',
        status: boundary.data === 'request' ? 400 : 503,
        error: parseAssetProjection({
          kind: 'WorkshopImageRequestProtocolError',
          code: 'WORKSHOP_IMAGE_REQUEST_PROTOCOL_INVALID',
          classification: boundary.data,
        }),
      });
    }
    if (isAuthenticWorkshopBlobProtocolError(error)) {
      const boundary = protocolBoundarySchema.safeParse(error.boundary);
      if (!boundary.success) throw new Error('Invalid Blob protocol projection');
      return Object.freeze({
        code: boundary.data === 'request' ? 'INVALID_REQUEST' : 'SERVICE_UNAVAILABLE',
        status: boundary.data === 'request' ? 400 : 503,
        error: parseAssetProjection({
          kind: 'WorkshopBlobProtocolError',
          code: 'WORKSHOP_BLOB_PROTOCOL_INVALID',
          classification: boundary.data,
        }),
      });
    }
    if (isAuthenticWorkshopImageUploadConfigurationError(error)) {
      const variable = assetConfigurationVariableSchema.safeParse(error.variableName);
      if (!variable.success) throw new Error('Invalid image configuration projection');
      return Object.freeze({
        code: 'SERVICE_UNAVAILABLE',
        status: 503,
        error: parseAssetProjection({
          kind: 'WorkshopImageUploadConfigurationError',
          code: 'WORKSHOP_IMAGE_UPLOAD_CONFIGURATION_INVALID',
          variableName: variable.data,
        }),
      });
    }
    if (isAuthenticWorkshopBlobProviderRuntimeConfigurationError(error)) {
      const variable = assetConfigurationVariableSchema.safeParse(error.variableName);
      const environment = deploymentEnvironmentSchema.safeParse(error.environment);
      if (!variable.success) throw new Error('Invalid Blob configuration projection');
      return Object.freeze({
        code: 'SERVICE_UNAVAILABLE',
        status: 503,
        error: parseAssetProjection({
          kind: 'WorkshopBlobProviderConfigurationError',
          code: 'WORKSHOP_BLOB_PROVIDER_CONFIGURATION_INVALID',
          variableName: variable.data,
          ...(environment.success ? { environment: environment.data } : {}),
        }),
      });
    }
    if (isAuthenticWorkshopDatabaseConfigurationError(error)) {
      const variable = assetConfigurationVariableSchema.safeParse(error.variableName);
      const environment = deploymentEnvironmentSchema.safeParse(error.environment);
      if (!variable.success || !environment.success) {
        throw new Error('Invalid database configuration projection');
      }
      return Object.freeze({
        code: 'SERVICE_UNAVAILABLE',
        status: 503,
        error: parseAssetProjection({
          kind: 'WorkshopDatabaseConfigurationError',
          code: 'WORKSHOP_DATABASE_CONFIGURATION_INVALID',
          variableName: variable.data,
          environment: environment.data,
        }),
      });
    }
    if (isAuthenticWorkshopIdentityKeyConfigurationError(error)) {
      const variables = z.array(identityConfigurationVariableSchema).max(16)
        .safeParse(error.invalidVariables);
      if (!variables.success) throw new Error('Invalid identity configuration projection');
      return Object.freeze({
        code: 'SERVICE_UNAVAILABLE',
        status: 503,
        error: parseAssetProjection({
          kind: 'WorkshopIdentityKeyConfigurationError',
          code: 'WORKSHOP_IDENTITY_KEY_CONFIGURATION_INVALID',
          invalidVariables: variables.data,
        }),
      });
    }
    if (isAuthenticWorkshopBlobProviderConfigurationError(error)) {
      return Object.freeze({
        code: 'SERVICE_UNAVAILABLE',
        status: 503,
        error: parseAssetProjection({
          kind: 'WorkshopBlobProviderConfigurationError',
          code: 'WORKSHOP_BLOB_PROVIDER_CONFIGURATION_INVALID',
        }),
      });
    }
  } catch {
    // Unknown, hostile, or stale provider errors fail to the generic safe outcome.
  }
  return Object.freeze({
    code: 'SERVICE_UNAVAILABLE',
    status: 503,
    error: unknownAssetFailure,
  });
}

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
  return workshopBrowserJsonResponse(workshopAssetHttpErrorSchemaV1, {
    schemaVersion: WORKSHOP_ASSET_HTTP_SCHEMA_VERSION,
    data: { code, message },
  }, {
    status,
    headers: {
      ...WORKSHOP_ASSET_NO_STORE_HEADERS,
      ...(code === 'NORMALIZATION_CAPACITY_EXCEEDED'
        ? { 'Retry-After': '1' }
        : {}),
    },
  });
}

export function projectWorkshopAssetError(
  error: unknown,
): WorkshopHttpFailureOutcome {
  const projected = projectKnownWorkshopAssetFailure(error);
  return Object.freeze({
    response: workshopAssetError(projected.code, projected.status),
    code: projected.code,
    status: projected.status,
    errorProjection: projected.error,
  });
}

export { hasNoQueryParameters };
