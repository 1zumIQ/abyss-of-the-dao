import 'server-only';

import { createEnvelopeSchema } from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

import {
  WORKSHOP_API_NO_STORE_HEADERS,
  workshopApiJsonErrorCodeSchema,
} from '@/app/workshop/api/_lib/http';
import { WorkshopIdentityError } from '@/modules/identity/domain';
import { WORKSHOP_PUBLICATION_HTTP_SCHEMA_VERSION } from '@/modules/publication/domain/browser-transport';
import { projectWorkshopPublicationError } from '@/modules/publication/server/publication-error';
import { workshopBrowserJsonResponse } from '@/platform/browser-json';
import { WorkshopMutationOutcomeUnknownError } from '@/platform/mutation-outcome';
import type { WorkshopHttpFailureOutcome } from '@/platform/observability';

const workshopPublicationTransportErrorCodeSchema = z.union([
  workshopApiJsonErrorCodeSchema,
  z.enum([
    'AUTHENTICATION_REQUIRED',
    'FORBIDDEN',
    'NOT_FOUND',
    'PUBLICATION_NOT_RETRYABLE',
    'PUBLICATION_CONFLICT',
    'SERVICE_UNAVAILABLE',
  ]),
]);

const mappedPublicationServiceErrorCodeSchema = z.enum([
  'PUBLICATION_NOT_FOUND',
  'PUBLICATION_STATE_CONFLICT',
  'PUBLICATION_FENCE_LOST',
]);

export const workshopPublicationHttpErrorSchemaV1 = createEnvelopeSchema(
  WORKSHOP_PUBLICATION_HTTP_SCHEMA_VERSION,
  z.object({
    code: workshopPublicationTransportErrorCodeSchema,
    message: z.string().min(1).max(256),
    outcomeUnknown: z.boolean(),
  }),
);

export type WorkshopPublicationHttpErrorCode = z.infer<
  typeof workshopPublicationTransportErrorCodeSchema
>;

const errorMappings = Object.freeze({
  INVALID_REQUEST: ['The Workshop publication request is invalid', 400],
  PAYLOAD_TOO_LARGE: ['The Workshop publication request is too large', 413],
  UNSUPPORTED_MEDIA_TYPE: [
    'The Workshop publication request media type is not supported',
    415,
  ],
  AUTHENTICATION_REQUIRED: ['A verified Discord session is required', 401],
  FORBIDDEN: ['The Workshop publication operation is not permitted', 403],
  NOT_FOUND: ['The requested Workshop publication does not exist', 404],
  PUBLICATION_NOT_RETRYABLE: ['The Workshop publication cannot be retried', 409],
  PUBLICATION_CONFLICT: ['The Workshop publication state has changed', 409],
  SERVICE_UNAVAILABLE: [
    'The Workshop publication service is temporarily unavailable',
    503,
  ],
} as const satisfies Readonly<Record<
  WorkshopPublicationHttpErrorCode,
  readonly [message: string, status: number]
>>);

export const WORKSHOP_PUBLICATION_NO_STORE_HEADERS = WORKSHOP_API_NO_STORE_HEADERS;

export function workshopPublicationHttpError(
  code: WorkshopPublicationHttpErrorCode,
  status?: number,
  outcomeUnknown = false,
): Response {
  const [message, defaultStatus] = errorMappings[code];
  return workshopBrowserJsonResponse(workshopPublicationHttpErrorSchemaV1, {
    schemaVersion: WORKSHOP_PUBLICATION_HTTP_SCHEMA_VERSION,
    data: { code, message, outcomeUnknown },
  }, {
    status: status ?? defaultStatus,
    headers: WORKSHOP_PUBLICATION_NO_STORE_HEADERS,
  });
}

export function projectWorkshopPublicationHttpError(
  error: unknown,
): WorkshopHttpFailureOutcome {
  let code: WorkshopPublicationHttpErrorCode = 'SERVICE_UNAVAILABLE';
  const outcomeUnknown = error instanceof WorkshopMutationOutcomeUnknownError;
  if (error instanceof WorkshopIdentityError) {
    if (error.code === 'AUTHENTICATION_REQUIRED') {
      code = 'AUTHENTICATION_REQUIRED';
    }
    else if (error.code === 'PROFILE_BANNED' || error.code === 'FORBIDDEN') {
      code = 'FORBIDDEN';
    }
  }
  else {
    const serviceCode = mappedPublicationServiceErrorCodeSchema.safeParse(
      typeof error === 'object' && error !== null && 'code' in error
        ? error.code
        : null,
    );
    if (serviceCode.success) {
      if (serviceCode.data === 'PUBLICATION_NOT_FOUND') {
        code = 'NOT_FOUND';
      }
      else if (serviceCode.data === 'PUBLICATION_STATE_CONFLICT') {
        code = 'PUBLICATION_NOT_RETRYABLE';
      }
      else if (serviceCode.data === 'PUBLICATION_FENCE_LOST') {
        code = 'PUBLICATION_CONFLICT';
      }
    }
  }
  const response = workshopPublicationHttpError(code, undefined, outcomeUnknown);
  return Object.freeze({
    response, code, status: response.status,
    errorProjection: projectWorkshopPublicationError(error),
  });
}
