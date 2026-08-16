import 'server-only';

import {
  WorkshopAuthoringError,
  deletedDraftAssetSchemaV1,
  renamedDraftAssetSchemaV1,
  workshopAuthoringErrorCodeSchema,
  type WorkshopAuthoringErrorCode,
} from '@/modules/authoring/domain';
import { WorkshopIdentityError } from '@/modules/identity/domain';
import { workshopBrowserJsonResponse } from '@/platform/browser-json';
import {
  WORKSHOP_API_NO_STORE_HEADERS,
  workshopApiJsonErrorCodeSchema,
} from '@/app/workshop/api/_lib/http';
import { createEnvelopeSchema } from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';
import type { WorkshopHttpFailureOutcome } from '@/platform/observability';

export const WORKSHOP_DRAFT_ASSET_HTTP_SCHEMA_VERSION = 1 as const;

const draftAssetTransportErrorCodeSchema = z.union([
  workshopApiJsonErrorCodeSchema,
  z.enum([
    'AUTHENTICATION_REQUIRED',
    'FORBIDDEN',
    'NOT_FOUND',
    'SERVICE_UNAVAILABLE',
  ]),
]);

const workshopDraftAssetHttpErrorCodeSchema = z.union([
  draftAssetTransportErrorCodeSchema,
  workshopAuthoringErrorCodeSchema,
]);

export const workshopRenamedDraftAssetHttpResponseSchemaV1 = createEnvelopeSchema(
  WORKSHOP_DRAFT_ASSET_HTTP_SCHEMA_VERSION,
  renamedDraftAssetSchemaV1,
);

export const workshopDeletedDraftAssetHttpResponseSchemaV1 = createEnvelopeSchema(
  WORKSHOP_DRAFT_ASSET_HTTP_SCHEMA_VERSION,
  deletedDraftAssetSchemaV1,
);

export const workshopDraftAssetHttpErrorSchemaV1 = createEnvelopeSchema(
  WORKSHOP_DRAFT_ASSET_HTTP_SCHEMA_VERSION,
  z.object({
    code: workshopDraftAssetHttpErrorCodeSchema,
    message: z.string().min(1).max(256),
  }),
);

export type WorkshopDraftAssetHttpErrorCode = z.infer<
  typeof workshopDraftAssetHttpErrorCodeSchema
>;

const authoringMessages: Readonly<Record<WorkshopAuthoringErrorCode, string>> = Object.freeze({
  DRAFT_NOT_FOUND: 'The requested Workshop draft does not exist',
  DRAFT_NOT_EDITABLE: 'The requested Workshop draft is not editable',
  DRAFT_REVISION_CONFLICT: 'The Workshop draft revision is stale',
  DRAFT_DATA_INVALID: 'The Workshop draft data is temporarily unavailable',
  SERVER_OWNED_DRAFT_FIELD_CHANGED: 'A server-owned Workshop draft field cannot be changed',
  ENTRY_NOT_FOUND: 'The requested Workshop entry does not exist',
  ENTRY_IDENTITY_CHANGED: 'A server-owned Workshop entry identity cannot be changed',
  ENTRY_CONVERSION_INVALID: 'The Workshop entry cannot use the requested representation',
  ENTRY_ORDER_INVALID: 'The Workshop entry ordering is invalid',
  PORTRAIT_VARIANT_NOT_FOUND: 'The requested portrait variant does not exist',
  RELATION_TARGET_UNAVAILABLE: 'A requested Workshop relation target is unavailable',
  STYLE_NOT_FOUND: 'The requested Workshop style does not exist',
  STYLE_PATH_CONFLICT: 'The requested Workshop style path is already in use',
  STYLE_ORDER_INVALID: 'The Workshop style ordering is invalid',
  ASSET_NOT_FOUND: 'The requested Workshop draft asset does not exist',
  ASSET_PATH_CONFLICT: 'The requested Workshop draft asset path is already in use',
  ASSET_REFERENCE_PARSE_FAILED: 'The Workshop draft asset references could not be updated safely',
  AUTHORING_SECTION_TOO_LARGE: 'The Workshop authoring section exceeds its content size limit',
  MUTABLE_DRAFT_QUOTA_EXCEEDED: 'The Workshop unpublished content quota would be exceeded',
  PACKAGE_NOT_FOUND: 'The requested Workshop package does not exist',
  PACKAGE_RELEASE_NOT_FOUND: 'The Workshop package has no published release',
  PACKAGE_RELEASE_DATA_INVALID: 'The Workshop release data is temporarily unavailable',
  PACKAGE_WORKFLOW_ACTIVE: 'The Workshop package already has an active version workflow',
  PACKAGE_ALREADY_PUBLISHED: 'A published Workshop package cannot be changed this way',
  PACKAGE_SLUG_CONFLICT: 'The Workshop package slug is already in use',
  PROFILE_USAGE_NOT_FOUND: 'The Workshop publisher usage data is temporarily unavailable',
});

const authoringStatuses: Readonly<Record<WorkshopAuthoringErrorCode, number>> = Object.freeze({
  DRAFT_NOT_FOUND: 404,
  DRAFT_NOT_EDITABLE: 409,
  DRAFT_REVISION_CONFLICT: 409,
  DRAFT_DATA_INVALID: 503,
  SERVER_OWNED_DRAFT_FIELD_CHANGED: 409,
  ENTRY_NOT_FOUND: 404,
  ENTRY_IDENTITY_CHANGED: 409,
  ENTRY_CONVERSION_INVALID: 422,
  ENTRY_ORDER_INVALID: 422,
  PORTRAIT_VARIANT_NOT_FOUND: 404,
  RELATION_TARGET_UNAVAILABLE: 422,
  STYLE_NOT_FOUND: 404,
  STYLE_PATH_CONFLICT: 409,
  STYLE_ORDER_INVALID: 422,
  ASSET_NOT_FOUND: 404,
  ASSET_PATH_CONFLICT: 409,
  ASSET_REFERENCE_PARSE_FAILED: 422,
  AUTHORING_SECTION_TOO_LARGE: 413,
  MUTABLE_DRAFT_QUOTA_EXCEEDED: 413,
  PACKAGE_NOT_FOUND: 404,
  PACKAGE_RELEASE_NOT_FOUND: 409,
  PACKAGE_RELEASE_DATA_INVALID: 503,
  PACKAGE_WORKFLOW_ACTIVE: 409,
  PACKAGE_ALREADY_PUBLISHED: 409,
  PACKAGE_SLUG_CONFLICT: 409,
  PROFILE_USAGE_NOT_FOUND: 503,
});

const transportMessages: Readonly<Record<
  z.infer<typeof draftAssetTransportErrorCodeSchema>,
  string
>> = Object.freeze({
  INVALID_REQUEST: 'The Workshop draft asset request is invalid',
  PAYLOAD_TOO_LARGE: 'The Workshop draft asset request is too large',
  UNSUPPORTED_MEDIA_TYPE: 'The Workshop draft asset request media type is not supported',
  AUTHENTICATION_REQUIRED: 'A verified Discord session is required',
  FORBIDDEN: 'The Workshop draft asset operation is not permitted',
  NOT_FOUND: 'The requested Workshop draft asset endpoint does not exist',
  SERVICE_UNAVAILABLE: 'The Workshop draft asset service is temporarily unavailable',
});

export function workshopDraftAssetError(
  code: WorkshopDraftAssetHttpErrorCode,
  status: number,
): Response {
  const message = workshopAuthoringErrorCodeSchema.safeParse(code).success
    ? authoringMessages[code as WorkshopAuthoringErrorCode]
    : transportMessages[code as keyof typeof transportMessages];
  return workshopBrowserJsonResponse(workshopDraftAssetHttpErrorSchemaV1, {
    schemaVersion: WORKSHOP_DRAFT_ASSET_HTTP_SCHEMA_VERSION,
    data: { code, message },
  }, {
    status,
    headers: WORKSHOP_API_NO_STORE_HEADERS,
  });
}

export function projectWorkshopDraftAssetError(
  error: unknown,
): WorkshopHttpFailureOutcome {
  let code: WorkshopDraftAssetHttpErrorCode = 'SERVICE_UNAVAILABLE';
  let status = 503;
  if (error instanceof WorkshopAuthoringError) {
    code = error.code;
    status = authoringStatuses[error.code];
  }
  else if (error instanceof WorkshopIdentityError) {
    if (error.code === 'AUTHENTICATION_REQUIRED') {
      code = 'AUTHENTICATION_REQUIRED';
      status = 401;
    }
    else if (error.code === 'PROFILE_BANNED' || error.code === 'FORBIDDEN') {
      code = 'FORBIDDEN';
      status = 403;
    }
  }
  return Object.freeze({
    response: workshopDraftAssetError(code, status),
    code,
    status,
  });
}

export function mapWorkshopDraftAssetError(error: unknown): Response {
  return projectWorkshopDraftAssetError(error).response;
}
