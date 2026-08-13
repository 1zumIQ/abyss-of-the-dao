import 'server-only';

import {
  WORKSHOP_PUBLISHER_ADMIN_SCHEMA_VERSION,
  WorkshopPublisherAdministrationError,
  workshopPublisherAdministrationErrorCodeSchema,
} from '@/modules/identity/domain';
import {
  workshopAdministrationAccessHttpErrorCode,
} from '@/modules/administration/server/http-access-error';
import {
  WORKSHOP_API_NO_STORE_HEADERS,
  workshopApiJsonErrorCodeSchema,
} from '@/app/workshop/api/_lib/http';
import { createEnvelopeSchema } from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';
import { workshopBrowserJsonResponse } from '@/platform/browser-json';
import type { WorkshopHttpFailureOutcome } from '@/platform/observability';

const workshopPublisherAdminTransportErrorCodeSchema = z.union([
  workshopApiJsonErrorCodeSchema,
  z.enum([
    'AUTHENTICATION_REQUIRED',
    'FORBIDDEN',
    'NOT_FOUND',
    'SERVICE_UNAVAILABLE',
  ]),
]);

export const workshopPublisherAdminHttpErrorCodeSchema = z.union([
  workshopPublisherAdminTransportErrorCodeSchema,
  workshopPublisherAdministrationErrorCodeSchema,
]);

export const workshopPublisherAdminHttpErrorSchemaV1 = createEnvelopeSchema(
  WORKSHOP_PUBLISHER_ADMIN_SCHEMA_VERSION,
  z.object({
    code: workshopPublisherAdminHttpErrorCodeSchema,
    message: z.string().min(1).max(256),
  }),
);

export const WORKSHOP_PUBLISHER_ADMIN_NO_STORE_HEADERS = Object.freeze({
  ...WORKSHOP_API_NO_STORE_HEADERS,
  'Cross-Origin-Resource-Policy': 'same-origin',
} satisfies Readonly<Record<string, string>>);

type WorkshopPublisherAdminHttpErrorCode = z.infer<
  typeof workshopPublisherAdminHttpErrorCodeSchema
>;

const messages = Object.freeze({
  INVALID_REQUEST: 'The Workshop publisher administration request is invalid',
  PAYLOAD_TOO_LARGE: 'The Workshop publisher administration request is too large',
  UNSUPPORTED_MEDIA_TYPE: 'The Workshop publisher administration media type is not supported',
  AUTHENTICATION_REQUIRED: 'A verified Discord session is required',
  FORBIDDEN: 'Workshop administration permission is required',
  NOT_FOUND: 'The requested Workshop administration resource does not exist',
  SERVICE_UNAVAILABLE: 'The Workshop publisher administration service is unavailable',
  PUBLISHER_NOT_FOUND: 'The requested Workshop administration resource does not exist',
  ADMIN_STATE_CONFLICT: 'The Workshop publisher state changed before this request',
  MUTATION_ID_CONFLICT: 'The Workshop administration mutation ID is already in use',
  LAST_ACTIVE_ADMIN: 'The last active Workshop administrator must be retained',
  ADMIN_DATA_INTEGRITY_FAILED: 'The Workshop publisher administration data is unavailable',
} satisfies Record<WorkshopPublisherAdminHttpErrorCode, string>);

const statuses = Object.freeze({
  INVALID_REQUEST: 400,
  PAYLOAD_TOO_LARGE: 413,
  UNSUPPORTED_MEDIA_TYPE: 415,
  AUTHENTICATION_REQUIRED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  SERVICE_UNAVAILABLE: 503,
  PUBLISHER_NOT_FOUND: 404,
  ADMIN_STATE_CONFLICT: 409,
  MUTATION_ID_CONFLICT: 409,
  LAST_ACTIVE_ADMIN: 409,
  ADMIN_DATA_INTEGRITY_FAILED: 503,
} satisfies Record<WorkshopPublisherAdminHttpErrorCode, number>);

export function workshopPublisherAdminHttpError(
  code: WorkshopPublisherAdminHttpErrorCode,
  status = statuses[code],
): Response {
  return workshopBrowserJsonResponse(workshopPublisherAdminHttpErrorSchemaV1, {
    schemaVersion: WORKSHOP_PUBLISHER_ADMIN_SCHEMA_VERSION,
    data: { code, message: messages[code] },
  }, {
    status,
    headers: WORKSHOP_PUBLISHER_ADMIN_NO_STORE_HEADERS,
  });
}

export function projectWorkshopPublisherAdminHttpError(
  error: unknown,
): WorkshopHttpFailureOutcome {
  let code: WorkshopPublisherAdminHttpErrorCode = 'SERVICE_UNAVAILABLE';
  if (error instanceof WorkshopPublisherAdministrationError) {
    const parsed = workshopPublisherAdministrationErrorCodeSchema.safeParse(error.code);
    if (parsed.success) {
      code = parsed.data === 'PUBLISHER_NOT_FOUND' ? 'NOT_FOUND' : parsed.data;
    }
  }
  else {
    const accessCode = workshopAdministrationAccessHttpErrorCode(error);
    if (accessCode) code = accessCode;
  }
  const response = workshopPublisherAdminHttpError(code);
  return Object.freeze({ response, code, status: response.status });
}

export function mapWorkshopPublisherAdminHttpError(error: unknown): Response {
  return projectWorkshopPublisherAdminHttpError(error).response;
}
