import 'server-only';

import { createEnvelopeSchema } from '@daoyuan/schema/versioned-envelope';
import {
  WorkshopModerationError,
  WorkshopModerationHttpErrorSchemaVersion,
  WorkshopReleaseModerationError,
  workshopModerationErrorCodeSchema,
  workshopReleaseModerationErrorCodeSchema,
  type WorkshopModerationErrorCode,
  type WorkshopReleaseModerationErrorCode,
} from '@/modules/moderation/domain';
import {
  workshopAdministrationAccessHttpErrorCode,
} from '@/modules/administration/server/http-access-error';
import {
  WORKSHOP_API_NO_STORE_HEADERS,
  workshopApiJsonErrorCodeSchema,
} from '@/app/workshop/api/_lib/http';
import { z } from 'zod';
import { workshopBrowserJsonResponse } from '@/platform/browser-json';
import type { WorkshopHttpFailureOutcome } from '@/platform/observability';

export const WORKSHOP_MODERATION_HTTP_SCHEMA_VERSION =
  WorkshopModerationHttpErrorSchemaVersion;

const workshopModerationTransportErrorCodeSchema = z.union([
  workshopApiJsonErrorCodeSchema,
  z.enum([
    'AUTHENTICATION_REQUIRED',
    'FORBIDDEN',
    'NOT_FOUND',
    'SERVICE_UNAVAILABLE',
  ]),
]);

const workshopModerationPublicHttpErrorCodeSchema = z.union([
  workshopModerationTransportErrorCodeSchema,
  z.enum([
    'PACKAGE_STATE_CONFLICT',
    'RELEASE_STATE_CONFLICT',
    'MUTATION_ID_CONFLICT',
  ]),
]);

export const workshopModerationHttpErrorSchemaV1 = createEnvelopeSchema(
  WORKSHOP_MODERATION_HTTP_SCHEMA_VERSION,
  z.object({
    code: workshopModerationPublicHttpErrorCodeSchema,
    message: z.string().min(1).max(256),
  }),
);

export type WorkshopModerationHttpErrorCode = z.infer<
  typeof workshopModerationTransportErrorCodeSchema
> | WorkshopModerationErrorCode | WorkshopReleaseModerationErrorCode;

type ErrorMapping = Readonly<{
  message: string;
  status: number;
}>;

const transportErrors = Object.freeze({
  INVALID_REQUEST: {
    message: 'The Workshop moderation request is invalid',
    status: 400,
  },
  PAYLOAD_TOO_LARGE: {
    message: 'The Workshop moderation request is too large',
    status: 413,
  },
  UNSUPPORTED_MEDIA_TYPE: {
    message: 'The Workshop moderation request media type is not supported',
    status: 415,
  },
  AUTHENTICATION_REQUIRED: {
    message: 'A verified Discord session is required',
    status: 401,
  },
  FORBIDDEN: {
    message: 'Workshop administration permission is required',
    status: 403,
  },
  NOT_FOUND: {
    message: 'The requested Workshop package does not exist',
    status: 404,
  },
  SERVICE_UNAVAILABLE: {
    message: 'The Workshop moderation service is temporarily unavailable',
    status: 503,
  },
} as const satisfies Record<
  z.infer<typeof workshopModerationTransportErrorCodeSchema>,
  ErrorMapping
>);

const moderationErrors = Object.freeze({
  PACKAGE_NOT_FOUND: transportErrors.NOT_FOUND,
  PACKAGE_STATE_CONFLICT: {
    message: 'The Workshop package moderation state has changed',
    status: 409,
  },
  MUTATION_ID_CONFLICT: {
    message: 'The Workshop package moderation mutation ID is already in use',
    status: 409,
  },
  MODERATION_DATA_INTEGRITY_FAILED: transportErrors.SERVICE_UNAVAILABLE,
} as const satisfies Record<WorkshopModerationErrorCode, ErrorMapping>);

const releaseModerationErrors = Object.freeze({
  RELEASE_NOT_FOUND: transportErrors.NOT_FOUND,
  RELEASE_STATE_CONFLICT: {
    message: 'The Workshop release moderation state has changed',
    status: 409,
  },
  MUTATION_ID_CONFLICT: {
    message: 'The Workshop moderation mutation ID is already in use',
    status: 409,
  },
  RELEASE_MODERATION_DATA_INTEGRITY_FAILED: transportErrors.SERVICE_UNAVAILABLE,
} as const satisfies Record<WorkshopReleaseModerationErrorCode, ErrorMapping>);

export const WORKSHOP_MODERATION_NO_STORE_HEADERS = Object.freeze({
  ...WORKSHOP_API_NO_STORE_HEADERS,
  'Cross-Origin-Resource-Policy': 'same-origin',
} satisfies Readonly<Record<string, string>>);

export function workshopModerationHttpError(
  code: WorkshopModerationHttpErrorCode,
  status?: number,
): Response {
  const mapping = (
    moderationErrors as Readonly<Partial<
      Record<WorkshopModerationHttpErrorCode, ErrorMapping>
    >>
  )[code] ?? (
    releaseModerationErrors as Readonly<Partial<
      Record<WorkshopModerationHttpErrorCode, ErrorMapping>
    >>
  )[code]
    ?? transportErrors[code as keyof typeof transportErrors]
    ?? transportErrors.SERVICE_UNAVAILABLE;
  const publicCode = code === 'PACKAGE_NOT_FOUND' || code === 'RELEASE_NOT_FOUND'
    ? 'NOT_FOUND'
    : code === 'MODERATION_DATA_INTEGRITY_FAILED'
      || code === 'RELEASE_MODERATION_DATA_INTEGRITY_FAILED'
      ? 'SERVICE_UNAVAILABLE'
      : code;
  return workshopBrowserJsonResponse(workshopModerationHttpErrorSchemaV1, {
    schemaVersion: WORKSHOP_MODERATION_HTTP_SCHEMA_VERSION,
    data: {
      code: publicCode,
      message: mapping.message,
    },
  }, {
    status: status ?? mapping.status,
    headers: WORKSHOP_MODERATION_NO_STORE_HEADERS,
  });
}

export function projectWorkshopModerationHttpError(
  error: unknown,
): WorkshopHttpFailureOutcome {
  let code: WorkshopModerationHttpErrorCode = 'SERVICE_UNAVAILABLE';
  if (error instanceof WorkshopModerationError) {
    const parsed = workshopModerationErrorCodeSchema.safeParse(error.code);
    if (parsed.success) code = parsed.data;
  }
  else if (error instanceof WorkshopReleaseModerationError) {
    const parsed = workshopReleaseModerationErrorCodeSchema.safeParse(error.code);
    if (parsed.success) code = parsed.data;
  }
  else {
    const accessCode = workshopAdministrationAccessHttpErrorCode(error);
    if (accessCode) code = accessCode;
  }
  const publicCode = code === 'PACKAGE_NOT_FOUND' || code === 'RELEASE_NOT_FOUND'
    ? 'NOT_FOUND'
    : code === 'MODERATION_DATA_INTEGRITY_FAILED'
      || code === 'RELEASE_MODERATION_DATA_INTEGRITY_FAILED'
      ? 'SERVICE_UNAVAILABLE'
      : code;
  const response = workshopModerationHttpError(code);
  return Object.freeze({ response, code: publicCode, status: response.status });
}

export function mapWorkshopModerationHttpError(error: unknown): Response {
  return projectWorkshopModerationHttpError(error).response;
}
