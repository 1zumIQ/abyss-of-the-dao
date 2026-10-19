import 'server-only';

import { createEnvelopeSchema } from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

import {
  WorkshopCleanupAdministrationError,
  WorkshopCleanupAdministrationSchemaVersion,
  workshopCleanupAdministrationErrorCodeSchema,
  type WorkshopCleanupAdministrationErrorCode,
} from '@/modules/administration/domain';
import {
  workshopAdministrationAccessHttpErrorCode,
} from '@/modules/administration/server/http-access-error';
import {
  WORKSHOP_API_NO_STORE_HEADERS,
  workshopApiJsonErrorCodeSchema,
} from '@/app/workshop/api/_lib/http';
import { workshopBrowserJsonResponse } from '@/platform/browser-json';
import type { WorkshopHttpFailureOutcome } from '@/platform/observability';

const cleanupTransportErrorCodeSchema = z.union([
  workshopApiJsonErrorCodeSchema,
  z.enum([
    'AUTHENTICATION_REQUIRED',
    'FORBIDDEN',
    'NOT_FOUND',
    'SERVICE_UNAVAILABLE',
  ]),
]);

const cleanupPublicErrorCodeSchema = z.union([
  cleanupTransportErrorCodeSchema,
  z.enum(['CLEANUP_STATE_CONFLICT', 'MUTATION_ID_CONFLICT']),
]);

export const workshopCleanupAdministrationHttpErrorSchemaV1 =
  createEnvelopeSchema(
    WorkshopCleanupAdministrationSchemaVersion,
    z.object({
      code: cleanupPublicErrorCodeSchema,
      message: z.string().min(1).max(256),
    }),
  );

export const WORKSHOP_CLEANUP_ADMINISTRATION_NO_STORE_HEADERS = Object.freeze({
  ...WORKSHOP_API_NO_STORE_HEADERS,
  'Cross-Origin-Resource-Policy': 'same-origin',
} satisfies Readonly<Record<string, string>>);

type CleanupHttpErrorCode = z.infer<typeof cleanupTransportErrorCodeSchema>
  | WorkshopCleanupAdministrationErrorCode;

const errorMappings = Object.freeze({
  INVALID_REQUEST: { status: 400, message: 'Invalid cleanup administration request.' },
  PAYLOAD_TOO_LARGE: { status: 413, message: 'Cleanup administration request is too large.' },
  UNSUPPORTED_MEDIA_TYPE: { status: 415, message: 'Unsupported cleanup administration request format.' },
  AUTHENTICATION_REQUIRED: { status: 401, message: 'A verified main-site session is required.' },
  FORBIDDEN: { status: 403, message: 'This account does not have cleanup administration permission.' },
  NOT_FOUND: { status: 404, message: 'The requested cleanup resource does not exist.' },
  SERVICE_UNAVAILABLE: { status: 503, message: 'Cleanup administration is temporarily unavailable.' },
  CLEANUP_RESOURCE_NOT_FOUND: { status: 404, message: 'The requested cleanup resource does not exist.' },
  CLEANUP_STATE_CONFLICT: { status: 409, message: 'Cleanup state has changed. Reload before continuing.' },
  MUTATION_ID_CONFLICT: { status: 409, message: 'This mutation ID has already been used by another command.' },
  CLEANUP_DATA_INTEGRITY_FAILED: { status: 503, message: 'Cleanup administration is temporarily unavailable.' },
} as const satisfies Record<CleanupHttpErrorCode, Readonly<{
  status: number;
  message: string;
}>>);

export function workshopCleanupAdministrationHttpError(
  code: CleanupHttpErrorCode,
  status?: number,
): Response {
  const mapping = errorMappings[code];
  const publicCode = code === 'CLEANUP_RESOURCE_NOT_FOUND'
    ? 'NOT_FOUND'
    : code === 'CLEANUP_DATA_INTEGRITY_FAILED'
      ? 'SERVICE_UNAVAILABLE'
      : code;
  return workshopBrowserJsonResponse(
    workshopCleanupAdministrationHttpErrorSchemaV1,
    {
      schemaVersion: WorkshopCleanupAdministrationSchemaVersion,
      data: { code: publicCode, message: mapping.message },
    },
    {
      status: status ?? mapping.status,
      headers: WORKSHOP_CLEANUP_ADMINISTRATION_NO_STORE_HEADERS,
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
  const publicCode = code === 'CLEANUP_RESOURCE_NOT_FOUND'
    ? 'NOT_FOUND'
    : code === 'CLEANUP_DATA_INTEGRITY_FAILED'
      ? 'SERVICE_UNAVAILABLE'
      : code;
  const response = workshopCleanupAdministrationHttpError(code);
  return Object.freeze({ response, code: publicCode, status: response.status });
}
