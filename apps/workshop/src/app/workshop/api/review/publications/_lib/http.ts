import 'server-only';

import { createEnvelopeSchema } from '@daoyuan/schema/versioned-envelope';
import * as z from 'zod';

import {
  WORKSHOP_API_NO_STORE_HEADERS,
  workshopApiErrorMapping,
  workshopApiIdentityErrorCode,
  workshopApiTransportErrorCodeSchema,
  workshopApiTransportErrors,
} from '@/app/workshop/api/_lib/http';
import { WorkshopIdentityError } from '@daoyuan/workshop-governance/identity/domain';
import {
  getWorkshopPublicationStatusCommandSchemaV1,
  WORKSHOP_PUBLICATION_HTTP_SCHEMA_VERSION,
} from '@daoyuan/publication/domain/browser-transport';
import {
  projectWorkshopPublicationError,
  WorkshopPublicationError,
  type WorkshopPublicationErrorCode,
} from '@daoyuan/publication/server/publication-error';
import { workshopBrowserJsonResponse } from '@daoyuan/workshop-client/server/browser-json';
import { WorkshopMutationOutcomeUnknownError } from '@daoyuan/workshop-governance/identity/server/mutation-outcome';
import type { WorkshopHttpFailureOutcome } from '@daoyuan/workshop-observability/failure';

const workshopPublicationTransportErrorCodeSchema = z.union([
  workshopApiTransportErrorCodeSchema,
  z.enum([
    'PUBLICATION_NOT_RETRYABLE',
    'PUBLICATION_CONFLICT',
  ]),
]);

/** One publication, named by its route. */
export const publicationParametersSchema = z.strictObject({
  releasePublicationId: getWorkshopPublicationStatusCommandSchemaV1
    .shape.data.shape.releasePublicationId,
});

/** Why a publication request without a usable actor is rejected. */
export const publicationActorDenials = Object.freeze({
  authenticationRequired: 'A verified Discord session is required for Workshop publication review',
  forbidden: 'Workshop publication review permission is required',
});

const workshopPublicationHttpErrorSchemaV1 = createEnvelopeSchema(
  WORKSHOP_PUBLICATION_HTTP_SCHEMA_VERSION,
  z.object({
    code: workshopPublicationTransportErrorCodeSchema,
    message: z.string().min(1).max(256),
    outcomeUnknown: z.boolean(),
  }),
);

type WorkshopPublicationHttpErrorCode = z.infer<
  typeof workshopPublicationTransportErrorCodeSchema
>;

const transportErrors = workshopApiTransportErrors('publication', {
  NOT_FOUND: 'The requested Workshop publication does not exist',
});

const publicationErrors = Object.freeze({
  PUBLICATION_NOT_RETRYABLE: {
    message: 'The Workshop publication cannot be retried',
    status: 409,
  },
  PUBLICATION_CONFLICT: {
    message: 'The Workshop publication state has changed',
    status: 409,
  },
});

/** The service failures a caller can act on; every other one is unavailable. */
const publicationServiceCodes: Readonly<Partial<Record<
  WorkshopPublicationErrorCode,
  WorkshopPublicationHttpErrorCode
>>> = {
  PUBLICATION_NOT_FOUND: 'NOT_FOUND',
  PUBLICATION_STATE_CONFLICT: 'PUBLICATION_NOT_RETRYABLE',
  PUBLICATION_FENCE_LOST: 'PUBLICATION_CONFLICT',
};

export function workshopPublicationHttpError(
  code: WorkshopPublicationHttpErrorCode,
  outcomeUnknown = false,
): Response {
  const mapping = workshopApiErrorMapping(code, publicationErrors, transportErrors);
  return workshopBrowserJsonResponse(workshopPublicationHttpErrorSchemaV1, {
    schemaVersion: WORKSHOP_PUBLICATION_HTTP_SCHEMA_VERSION,
    data: { code, message: mapping.message, outcomeUnknown },
  }, {
    status: mapping.status,
    headers: WORKSHOP_API_NO_STORE_HEADERS,
  });
}

export function projectWorkshopPublicationHttpError(
  error: unknown,
): WorkshopHttpFailureOutcome {
  let code: WorkshopPublicationHttpErrorCode = 'SERVICE_UNAVAILABLE';
  const outcomeUnknown = error instanceof WorkshopMutationOutcomeUnknownError;
  if (error instanceof WorkshopIdentityError) {
    code = workshopApiIdentityErrorCode(error.code) ?? code;
  }
  else if (error instanceof WorkshopPublicationError) {
    code = publicationServiceCodes[error.code] ?? code;
  }
  const response = workshopPublicationHttpError(code, outcomeUnknown);
  return Object.freeze({
    response, code, status: response.status, ...(outcomeUnknown ? { outcome: 'unknown' as const } : {}),
    errorProjection: projectWorkshopPublicationError(error),
  });
}
