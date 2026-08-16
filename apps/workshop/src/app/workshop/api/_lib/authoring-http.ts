import 'server-only';

import {
  WorkshopAuthoringError,
  authoringPackageListItemSchemaV1,
  createdDraftEntrySchemaV1,
  createdNextVersionDraftSchemaV1,
  createdPackageDraftSchemaV1,
  createdPortraitVariantSchemaV1,
  deletedUnpublishedPackageSchemaV1,
  loadedAuthoringDraftSchemaV1,
  savedAuthoringDraftSchemaV1,
  workshopAuthoringDashboardSchemaV2,
  workshopAuthoringErrorCodeSchema,
  type WorkshopAuthoringDashboardV2,
  type WorkshopAuthoringErrorCode,
} from '@/modules/authoring/domain';
import { WorkshopIdentityError } from '@/modules/identity/domain';
import { createEnvelopeSchema } from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';
import { workshopBrowserJsonResponse } from '@/platform/browser-json';
import type { WorkshopHttpFailureOutcome } from '@/platform/observability';

import {
  WORKSHOP_API_NO_STORE_HEADERS,
  workshopApiJsonErrorCodeSchema,
} from './http';

export const WORKSHOP_AUTHORING_HTTP_SCHEMA_VERSION = 1 as const;
export const WORKSHOP_AUTHORING_DASHBOARD_HTTP_SCHEMA_VERSION = 2 as const;

const authoringTransportErrorCodeSchema = z.union([
  workshopApiJsonErrorCodeSchema,
  z.enum([
    'AUTHENTICATION_REQUIRED',
    'DRAFT_DIFF_UNAVAILABLE',
    'DRAFT_RESOLUTION_PREVIEW_UNAVAILABLE',
    'FORBIDDEN',
    'NOT_FOUND',
    'SERVICE_UNAVAILABLE',
  ]),
]);

export const workshopAuthoringHttpErrorCodeSchema = z.union([
  authoringTransportErrorCodeSchema,
  workshopAuthoringErrorCodeSchema,
]);

export const workshopCreatedPackageDraftHttpResponseSchemaV1 = createEnvelopeSchema(
  WORKSHOP_AUTHORING_HTTP_SCHEMA_VERSION,
  createdPackageDraftSchemaV1,
);

export const workshopCreatedNextVersionDraftHttpResponseSchemaV1 = createEnvelopeSchema(
  WORKSHOP_AUTHORING_HTTP_SCHEMA_VERSION,
  createdNextVersionDraftSchemaV1,
);

export const workshopLoadedAuthoringDraftHttpResponseSchemaV1 = createEnvelopeSchema(
  WORKSHOP_AUTHORING_HTTP_SCHEMA_VERSION,
  loadedAuthoringDraftSchemaV1,
);

export const workshopAuthoringPackageListHttpResponseSchemaV1 = createEnvelopeSchema(
  WORKSHOP_AUTHORING_HTTP_SCHEMA_VERSION,
  z.object({ packages: z.array(authoringPackageListItemSchemaV1) }),
);

export const workshopSavedAuthoringDraftHttpResponseSchemaV1 = createEnvelopeSchema(
  WORKSHOP_AUTHORING_HTTP_SCHEMA_VERSION,
  savedAuthoringDraftSchemaV1,
);

export const workshopCreatedDraftEntryHttpResponseSchemaV1 = createEnvelopeSchema(
  WORKSHOP_AUTHORING_HTTP_SCHEMA_VERSION,
  createdDraftEntrySchemaV1,
);

export const workshopCreatedPortraitVariantHttpResponseSchemaV1 = createEnvelopeSchema(
  WORKSHOP_AUTHORING_HTTP_SCHEMA_VERSION,
  createdPortraitVariantSchemaV1,
);

export const workshopDeletedUnpublishedPackageHttpResponseSchemaV1 = createEnvelopeSchema(
  WORKSHOP_AUTHORING_HTTP_SCHEMA_VERSION,
  deletedUnpublishedPackageSchemaV1,
);

export const workshopAuthoringDashboardHttpResponseSchemaV2 = createEnvelopeSchema(
  WORKSHOP_AUTHORING_DASHBOARD_HTTP_SCHEMA_VERSION,
  workshopAuthoringDashboardSchemaV2,
);

export const workshopAuthoringHttpErrorSchemaV1 = createEnvelopeSchema(
  WORKSHOP_AUTHORING_HTTP_SCHEMA_VERSION,
  z.object({
    code: workshopAuthoringHttpErrorCodeSchema,
    message: z.string().min(1).max(256),
  }),
);

export type WorkshopAuthoringHttpErrorCode = z.infer<
  typeof workshopAuthoringHttpErrorCodeSchema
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
  PACKAGE_ALREADY_PUBLISHED: 'A published Workshop package cannot be permanently deleted',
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
  z.infer<typeof authoringTransportErrorCodeSchema>,
  string
>> = Object.freeze({
  INVALID_REQUEST: 'The Workshop authoring request is invalid',
  PAYLOAD_TOO_LARGE: 'The Workshop authoring request is too large',
  UNSUPPORTED_MEDIA_TYPE: 'The Workshop authoring request media type is not supported',
  AUTHENTICATION_REQUIRED: 'A verified Discord session is required',
  DRAFT_DIFF_UNAVAILABLE: 'The Workshop draft must be valid before it can be compared',
  DRAFT_RESOLUTION_PREVIEW_UNAVAILABLE:
    'The Workshop draft must contain valid package and relation data before it can be resolved',
  FORBIDDEN: 'The Workshop authoring operation is not permitted',
  NOT_FOUND: 'The requested Workshop authoring endpoint does not exist',
  SERVICE_UNAVAILABLE: 'The Workshop authoring service is temporarily unavailable',
});

export function workshopAuthoringHttpError(
  code: WorkshopAuthoringHttpErrorCode,
  status: number,
): Response {
  const message = workshopAuthoringErrorCodeSchema.safeParse(code).success
    ? authoringMessages[code as WorkshopAuthoringErrorCode]
    : transportMessages[code as keyof typeof transportMessages];
  return workshopBrowserJsonResponse(workshopAuthoringHttpErrorSchemaV1, {
    schemaVersion: WORKSHOP_AUTHORING_HTTP_SCHEMA_VERSION,
    data: { code, message },
  }, {
    status,
    headers: WORKSHOP_API_NO_STORE_HEADERS,
  });
}

export function workshopAuthoringHttpFailure(
  code: WorkshopAuthoringHttpErrorCode,
  status: number,
): WorkshopHttpFailureOutcome {
  return Object.freeze({
    response: workshopAuthoringHttpError(code, status),
    code,
    status,
  });
}

export function projectWorkshopAuthoringHttpError(
  error: unknown,
): WorkshopHttpFailureOutcome {
  let code: WorkshopAuthoringHttpErrorCode = 'SERVICE_UNAVAILABLE';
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
  return workshopAuthoringHttpFailure(code, status);
}

export function mapWorkshopAuthoringHttpError(error: unknown): Response {
  return projectWorkshopAuthoringHttpError(error).response;
}

export function workshopAuthoringDataResponse<Data>(
  dataSchema: z.ZodType<Data>,
  data: unknown,
  status = 200,
): Response {
  const responseSchema = createEnvelopeSchema(
    WORKSHOP_AUTHORING_HTTP_SCHEMA_VERSION,
    dataSchema,
  );
  return workshopBrowserJsonResponse(responseSchema, {
    schemaVersion: WORKSHOP_AUTHORING_HTTP_SCHEMA_VERSION,
    data,
  }, {
    status,
    headers: WORKSHOP_API_NO_STORE_HEADERS,
  });
}

export function workshopAuthoringDashboardResponse(
  dashboard: WorkshopAuthoringDashboardV2,
): Response {
  return workshopBrowserJsonResponse(
    workshopAuthoringDashboardHttpResponseSchemaV2,
    {
      schemaVersion: WORKSHOP_AUTHORING_DASHBOARD_HTTP_SCHEMA_VERSION,
      data: dashboard,
    },
    { headers: WORKSHOP_API_NO_STORE_HEADERS },
  );
}
