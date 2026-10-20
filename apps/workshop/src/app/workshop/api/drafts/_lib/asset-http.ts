import 'server-only';

import {
  classifyWorkshopAuthoringError,
  workshopAuthoringErrorPresentation,
} from '@/app/workshop/api/authoring/_lib/error-presentation';

import {
  deletedDraftAssetSchemaV1,
  renamedDraftAssetSchemaV1,
  workshopAuthoringErrorCodeSchema,
} from '@/modules/authoring/domain';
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
  const authoringCode = workshopAuthoringErrorCodeSchema.safeParse(code);
  const message = authoringCode.success
    ? workshopAuthoringErrorPresentation[authoringCode.data].message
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
  const { code, status } = classifyWorkshopAuthoringError(error);
  return Object.freeze({
    response: workshopDraftAssetError(code, status),
    code,
    status,
  });
}
