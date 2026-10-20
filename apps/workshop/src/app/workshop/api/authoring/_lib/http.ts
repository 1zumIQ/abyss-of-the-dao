import 'server-only';

import {
  classifyWorkshopAuthoringError,
  workshopAuthoringErrorPresentation,
} from '@/app/workshop/api/authoring/_lib/error-presentation';

import {
  createdDraftEntrySchemaV1,
  createdNextVersionDraftSchemaV1,
  createdPackageDraftSchemaV1,
  deletedUnpublishedPackageSchemaV1,
  savedAuthoringDraftSchemaV1,
  workshopAuthoringDashboardSchemaV1,
  workshopAuthoringErrorCodeSchema,
  type WorkshopAuthoringDashboardV1,
} from '@/modules/authoring/domain';
import { createEnvelopeSchema } from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';
import { workshopBrowserJsonResponse } from '@/platform/browser-json';
import type { WorkshopHttpFailureOutcome } from '@/platform/observability';

import {
  WORKSHOP_API_NO_STORE_HEADERS,
  workshopApiErrorMapping,
  workshopApiTransportErrorCodeSchema,
  workshopApiTransportErrors,
} from '../../_lib/http';

export const WORKSHOP_AUTHORING_HTTP_SCHEMA_VERSION = 1 as const;
export const WORKSHOP_AUTHORING_DASHBOARD_HTTP_SCHEMA_VERSION = 1 as const;

const authoringTransportErrorCodeSchema = z.union([
  workshopApiTransportErrorCodeSchema,
  z.enum([
    'DRAFT_DIFF_UNAVAILABLE',
    'DRAFT_RESOLUTION_PREVIEW_UNAVAILABLE',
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

export const workshopSavedAuthoringDraftHttpResponseSchemaV1 = createEnvelopeSchema(
  WORKSHOP_AUTHORING_HTTP_SCHEMA_VERSION,
  savedAuthoringDraftSchemaV1,
);

export const workshopCreatedDraftEntryHttpResponseSchemaV1 = createEnvelopeSchema(
  WORKSHOP_AUTHORING_HTTP_SCHEMA_VERSION,
  createdDraftEntrySchemaV1,
);

export const workshopDeletedUnpublishedPackageHttpResponseSchemaV1 = createEnvelopeSchema(
  WORKSHOP_AUTHORING_HTTP_SCHEMA_VERSION,
  deletedUnpublishedPackageSchemaV1,
);

export const workshopAuthoringDashboardHttpResponseSchemaV1 = createEnvelopeSchema(
  WORKSHOP_AUTHORING_DASHBOARD_HTTP_SCHEMA_VERSION,
  workshopAuthoringDashboardSchemaV1,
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

const transportErrors = workshopApiTransportErrors('authoring');

const authoringErrors = Object.freeze({
  ...workshopAuthoringErrorPresentation,
  DRAFT_DIFF_UNAVAILABLE: {
    status: 422,
    message: 'The Workshop draft must be valid before it can be compared',
  },
  DRAFT_RESOLUTION_PREVIEW_UNAVAILABLE: {
    status: 422,
    message: 'The Workshop draft must contain valid package and relation data before it can be resolved',
  },
});

export function workshopAuthoringHttpError(
  code: WorkshopAuthoringHttpErrorCode,
  status: number,
): Response {
  const { message } = workshopApiErrorMapping(code, authoringErrors, transportErrors);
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
  const { code, status } = classifyWorkshopAuthoringError(error);
  return workshopAuthoringHttpFailure(code, status);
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
  dashboard: WorkshopAuthoringDashboardV1,
): Response {
  return workshopBrowserJsonResponse(
    workshopAuthoringDashboardHttpResponseSchemaV1,
    {
      schemaVersion: WORKSHOP_AUTHORING_DASHBOARD_HTTP_SCHEMA_VERSION,
      data: dashboard,
    },
    { headers: WORKSHOP_API_NO_STORE_HEADERS },
  );
}
