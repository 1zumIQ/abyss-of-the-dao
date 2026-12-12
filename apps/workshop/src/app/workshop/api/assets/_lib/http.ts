import 'server-only';

import {
  isAuthenticWorkshopImageError,
  isAuthenticWorkshopWebpProfileError,
  workshopImageErrorCodeSchema,
  workshopImageFailurePhaseSchema,
  workshopImageProviderFailureReasonSchema,
  workshopWebpProfileViolationSchema,
  type WorkshopImageErrorCode,
} from '@daoyuan/domain/assets';
import {
  isAuthenticWorkshopIdentityError,
  workshopIdentityErrorCodeSchema,
} from '@daoyuan/workshop-governance/identity/domain';
import {
  isAuthenticWorkshopBlobProviderConfigurationError,
  isAuthenticWorkshopBlobProtocolError,
} from '@daoyuan/blob/workshop/server/errors';
import {
  isAuthenticWorkshopR2ConfigurationError,
} from '@daoyuan/blob/workshop/server/r2-runtime-config';
import {
  isAuthenticWorkshopDatabaseConfigurationError,
} from '@daoyuan/database/workshop/contract';
import {
  isAuthenticWorkshopIdentityKeyConfigurationError,
} from '@daoyuan/workshop-governance/identity/server/config';
import { workshopBrowserJsonResponse } from '@daoyuan/workshop-client/server/browser-json';
import {
  WORKSHOP_API_NO_STORE_HEADERS,
  WORKSHOP_API_TRANSPORT_ERROR_STATUSES,
  hasNoQueryParameters,
  workshopApiErrorMapping,
  workshopApiIdentityErrorCode,
  workshopApiTransportErrorCodeSchema,
  workshopApiTransportErrors,
  type WorkshopApiErrorMapping,
} from '@/app/workshop/api/_lib/http';
import { createWorkshopProviderCacheHeaders } from '#workshop/provider/cache-headers';
import { createEnvelopeSchema } from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';
import type { WorkshopHttpFailureOutcome } from '@daoyuan/workshop-observability/failure';
import {
  sanitizedWorkshopErrorSchema,
  type SanitizedWorkshopError,
} from '@daoyuan/workshop-observability/failure/contract';

const WORKSHOP_ASSET_HTTP_SCHEMA_VERSION = 1 as const;

const workshopAssetHttpErrorCodeSchema = z.union([
  workshopApiTransportErrorCodeSchema,
  workshopImageErrorCodeSchema,
]);

export const workshopAssetHttpErrorSchemaV1 = createEnvelopeSchema(
  WORKSHOP_ASSET_HTTP_SCHEMA_VERSION,
  z.object({
    code: workshopAssetHttpErrorCodeSchema,
    message: z.string().min(1).max(256),
  }),
);

type WorkshopAssetHttpErrorCode = z.infer<
  typeof workshopAssetHttpErrorCodeSchema
>;

// Private image previews address immutable normalized bytes, and Draft asset
// preview URLs carry the asset blobId as a content version, so both are safe
// to cache in the session-gated browser while CDN caching stays disabled.
export const WORKSHOP_ASSET_PREVIEW_CACHE_HEADERS = Object.freeze({
  'Cache-Control': 'private, max-age=31536000, immutable',
  ...createWorkshopProviderCacheHeaders('no-store'),
} satisfies Readonly<Record<string, string>>);

const imageErrors = Object.freeze({
  UPLOAD_INTENT_NOT_FOUND: { status: 404, message: 'The requested image upload does not exist' },
  UPLOAD_INTENT_EXPIRED: { status: 410, message: 'The requested image upload has expired' },
  UPLOAD_INTENT_STATE_CONFLICT: { status: 409, message: 'The image upload is not in the required state' },
  UPLOAD_DECLARED_SIZE_MISMATCH: { status: 422, message: 'The uploaded image size does not match its declaration' },
  PRIVATE_BLOB_QUOTA_EXCEEDED: { status: 413, message: 'The Workshop private image quota would be exceeded' },
  SOURCE_SIZE_EXCEEDED: { status: 413, message: 'The source image is too large' },
  SOURCE_MEDIA_TYPE_UNSUPPORTED: { status: 415, message: 'The source image type is not supported' },
  SOURCE_MEDIA_TYPE_MISMATCH: { status: 415, message: 'The source image type does not match its bytes' },
  SOURCE_ANIMATION_NOT_ALLOWED: { status: 422, message: 'Animated source images are not supported' },
  SOURCE_DIMENSIONS_INVALID: { status: 422, message: 'The source image dimensions are invalid' },
  SOURCE_PIXEL_LIMIT_EXCEEDED: { status: 422, message: 'The source image has too many pixels' },
  SOURCE_EDGE_LIMIT_EXCEEDED: { status: 422, message: 'A source image edge is too large' },
  SOURCE_DECODE_FAILED: { status: 422, message: 'The source image could not be decoded' },
  NORMALIZED_SIZE_EXCEEDED: { status: 413, message: 'The normalized image is too large' },
  NORMALIZATION_CAPACITY_EXCEEDED: { status: 429, message: 'Image normalization is busy; retry shortly' },
  NORMALIZATION_FAILED: { status: 422, message: 'The source image could not be normalized' },
  NORMALIZATION_PROVIDER_UNAVAILABLE: { status: 503, message: 'Image normalization provider is temporarily unavailable' },
  PRIVATE_IMAGE_NOT_FOUND: { status: 404, message: 'The requested private image does not exist' },
  PRIVATE_IMAGE_NOT_AVAILABLE: { status: 404, message: 'The requested private image is unavailable' },
  ASSET_NOT_FOUND: { status: 404, message: 'The requested draft asset does not exist' },
  ASSET_PATH_CONFLICT: { status: 409, message: 'The requested draft asset path is already in use' },
  DRAFT_NOT_EDITABLE: { status: 409, message: 'The requested Workshop draft is not editable' },
  DRAFT_REVISION_CONFLICT: { status: 409, message: 'The Workshop draft revision is stale' },
  ENTRY_CONTENT_INVALID: { status: 422, message: 'The entry content is not one importable native entry' },
  ENTRY_CONTENT_SIZE_EXCEEDED: { status: 413, message: 'The entry content is too large' },
  ENTRY_CONTENT_KIND_MISMATCH: { status: 422, message: 'The entry content kind does not match the entry' },
  ENTRY_NOT_FOUND: { status: 404, message: 'The requested draft entry does not exist' },
  PRIVATE_RESOURCE_BUSY: { status: 409, message: 'An equal resource is still being stored or deleted; retry shortly' },
  SCRIPT_AUTHORING_UNAVAILABLE: { status: 403, message: 'Script authoring is not available' },
} satisfies Record<WorkshopImageErrorCode, WorkshopApiErrorMapping>);

const transportErrors = workshopApiTransportErrors('asset');

const protocolBoundarySchema = z.enum(['request', 'policy', 'provider']);
const deploymentEnvironmentSchema = z.enum(['preview', 'production']);
const assetConfigurationVariableSchema = z.enum([
  'DAOYUAN_ENVIRONMENT',
  'DAOYUAN_WORKSHOP_PUBLIC_BLOB_ORIGIN',
  'DAOYUAN_WORKSHOP_R2_ACCOUNT_ID',
  'DAOYUAN_WORKSHOP_R2_ACCESS_KEY_ID',
  'DAOYUAN_WORKSHOP_R2_SECRET_ACCESS_KEY',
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

/** The broken WebP invariant and its chunk inventory, when a profile check failed. */
function projectWebpProfileCause(error: object): SanitizedWorkshopError | undefined {
  const cause = Reflect.getOwnPropertyDescriptor(error, 'cause');
  if (cause === undefined || !('value' in cause)) return undefined;
  if (!isAuthenticWorkshopWebpProfileError(cause.value)) return undefined;
  const violation = workshopWebpProfileViolationSchema.safeParse(cause.value.violation);
  if (!violation.success) return undefined;
  const counters: Record<string, number> = {};
  for (const chunk of cause.value.chunks) counters[chunk] = (counters[chunk] ?? 0) + 1;
  return {
    kind: 'WorkshopWebpProfileError',
    reason: violation.data,
    ...(Object.keys(counters).length === 0 ? {} : { counters }),
  };
}

function projectKnownWorkshopAssetFailure(error: unknown): ProjectedAssetFailure {
  try {
    if (isAuthenticWorkshopImageError(error)) {
      const parsedCode = workshopImageErrorCodeSchema.safeParse(error.code);
      if (!parsedCode.success) throw new Error('Invalid image error projection');
      const parsedPhase = workshopImageFailurePhaseSchema.safeParse(error.phase);
      const parsedReason = workshopImageProviderFailureReasonSchema.safeParse(error.reason);
      const profileCause = projectWebpProfileCause(error);
      return Object.freeze({
        code: parsedCode.data,
        status: imageErrors[parsedCode.data].status,
        error: parseAssetProjection({
          kind: 'WorkshopImageError',
          code: parsedCode.data,
          ...(parsedPhase.success ? { phase: parsedPhase.data } : {}),
          ...(parsedReason.success ? { reason: parsedReason.data } : {}),
          ...(profileCause === undefined ? {} : { cause: profileCause }),
        }),
      });
    }
    if (isAuthenticWorkshopIdentityError(error)) {
      const parsedCode = workshopIdentityErrorCodeSchema.safeParse(error.code);
      if (!parsedCode.success) throw new Error('Invalid identity error projection');
      const code = workshopApiIdentityErrorCode(parsedCode.data) ?? 'SERVICE_UNAVAILABLE';
      return Object.freeze({
        code,
        status: WORKSHOP_API_TRANSPORT_ERROR_STATUSES[code],
        error: parseAssetProjection({
          kind: 'WorkshopIdentityError',
          code: parsedCode.data,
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
    if (isAuthenticWorkshopR2ConfigurationError(error)) {
      const variable = assetConfigurationVariableSchema.safeParse(error.variableName);
      if (!variable.success) throw new Error('Invalid Blob configuration projection');
      return Object.freeze({
        code: 'SERVICE_UNAVAILABLE',
        status: 503,
        error: parseAssetProjection({
          kind: 'WorkshopBlobProviderConfigurationError',
          code: 'WORKSHOP_BLOB_PROVIDER_CONFIGURATION_INVALID',
          variableName: variable.data,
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
  // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- Unknown, hostile, or stale provider errors fail to the generic safe 503 projection below.
  } catch {}
  return Object.freeze({
    code: 'SERVICE_UNAVAILABLE',
    status: 503,
    error: unknownAssetFailure,
  });
}

export function workshopAssetError(
  code: WorkshopAssetHttpErrorCode,
  status: number,
): Response {
  const { message } = workshopApiErrorMapping(code, imageErrors, transportErrors);
  return workshopBrowserJsonResponse(workshopAssetHttpErrorSchemaV1, {
    schemaVersion: WORKSHOP_ASSET_HTTP_SCHEMA_VERSION,
    data: { code, message },
  }, {
    status,
    headers: {
      ...WORKSHOP_API_NO_STORE_HEADERS,
      ...(code === 'NORMALIZATION_CAPACITY_EXCEEDED' || code === 'PRIVATE_RESOURCE_BUSY'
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
