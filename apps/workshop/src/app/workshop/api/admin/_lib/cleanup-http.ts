import 'server-only';

import { createEnvelopeSchema } from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

import {
  WorkshopCleanupAdministrationError,
  WorkshopCleanupAdministrationSchemaVersion,
  workshopCleanupAdministrationErrorCodeSchema,
  type WorkshopCleanupAdministrationErrorCode,
} from '@daoyuan/workshop-governance/administration/domain';
import {
  workshopAdministrationAccessHttpErrorCode,
} from '@daoyuan/workshop-governance/administration/server/http-access-error';
import {
  WORKSHOP_ADMIN_API_NO_STORE_HEADERS,
  workshopApiErrorMapping,
  workshopApiTransportErrorCodeSchema,
  workshopApiTransportErrors,
  type WorkshopApiErrorMapping,
  type WorkshopApiTransportErrorCode,
} from '@/app/workshop/api/_lib/http';
import { workshopBrowserJsonResponse } from '@daoyuan/workshop-client/server/browser-json';
import type { WorkshopHttpFailureOutcome } from '@daoyuan/workshop-observability/failure';

const cleanupPublicErrorCodeSchema = z.union([
  workshopApiTransportErrorCodeSchema,
  z.enum(['CLEANUP_STATE_CONFLICT', 'MUTATION_ID_CONFLICT']),
]);

const workshopCleanupAdministrationHttpErrorSchemaV1 =
  createEnvelopeSchema(
    WorkshopCleanupAdministrationSchemaVersion,
    z.object({
      code: cleanupPublicErrorCodeSchema,
      message: z.string().min(1).max(256),
    }),
  );

type CleanupHttpErrorCode = WorkshopApiTransportErrorCode
  | WorkshopCleanupAdministrationErrorCode;

const transportErrors = workshopApiTransportErrors('cleanup administration', {
  INVALID_REQUEST: 'Invalid cleanup administration request.',
  PAYLOAD_TOO_LARGE: 'Cleanup administration request is too large.',
  UNSUPPORTED_MEDIA_TYPE: 'Unsupported cleanup administration request format.',
  AUTHENTICATION_REQUIRED: 'A verified main-site session is required.',
  FORBIDDEN: 'This account does not have cleanup administration permission.',
  NOT_FOUND: 'The requested cleanup resource does not exist.',
  SERVICE_UNAVAILABLE: 'Cleanup administration is temporarily unavailable.',
});

const cleanupErrors = Object.freeze({
  CLEANUP_RESOURCE_NOT_FOUND: transportErrors.NOT_FOUND,
  CLEANUP_STATE_CONFLICT: { status: 409, message: 'Cleanup state has changed. Reload before continuing.' },
  MUTATION_ID_CONFLICT: { status: 409, message: 'This mutation ID has already been used by another command.' },
  CLEANUP_DATA_INTEGRITY_FAILED: transportErrors.SERVICE_UNAVAILABLE,
} satisfies Record<WorkshopCleanupAdministrationErrorCode, WorkshopApiErrorMapping>);

/** Hides resource existence and internal integrity failures. */
function publicCleanupCode(code: CleanupHttpErrorCode) {
  if (code === 'CLEANUP_RESOURCE_NOT_FOUND') return 'NOT_FOUND';
  if (code === 'CLEANUP_DATA_INTEGRITY_FAILED') return 'SERVICE_UNAVAILABLE';
  return code;
}

export function workshopCleanupAdministrationHttpError(
  code: CleanupHttpErrorCode,
  status?: number,
): Response {
  const mapping = workshopApiErrorMapping(code, cleanupErrors, transportErrors);
  return workshopBrowserJsonResponse(
    workshopCleanupAdministrationHttpErrorSchemaV1,
    {
      schemaVersion: WorkshopCleanupAdministrationSchemaVersion,
      data: { code: publicCleanupCode(code), message: mapping.message },
    },
    {
      status: status ?? mapping.status,
      headers: WORKSHOP_ADMIN_API_NO_STORE_HEADERS,
    },
  );
}

export function projectWorkshopCleanupAdministrationHttpError(
  error: unknown,
): WorkshopHttpFailureOutcome {
  let code: CleanupHttpErrorCode = 'SERVICE_UNAVAILABLE';
  if (error instanceof WorkshopCleanupAdministrationError) {
    const parsed = workshopCleanupAdministrationErrorCodeSchema.safeParse(error.code);
    if (parsed.success) code = parsed.data;
  } else {
    code = workshopAdministrationAccessHttpErrorCode(error) ?? code;
  }
  const response = workshopCleanupAdministrationHttpError(code);
  return Object.freeze({ response, code: publicCleanupCode(code), status: response.status });
}
