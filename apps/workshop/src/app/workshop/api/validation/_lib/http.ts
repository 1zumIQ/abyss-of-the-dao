import 'server-only';

import {
  workshopAuthorSubmitDraftTransportResponseSchemaV1,
  WorkshopValidationProtocolSchemaVersion,
  WorkshopValidationError,
  workshopValidationErrorCodeSchema,
  type SubmitDraftOutcomeV1,
  type WorkshopValidationErrorCode,
} from '@/modules/validation/domain';
import {
  projectWorkshopAuthorSubmitDraftOutcomeTransport,
} from '@/modules/validation/server/author-transport';
import {
  WorkshopValidationAdmissionError,
} from '@/modules/validation/server/admission-error';
import { WorkshopIdentityError } from '@/modules/identity/domain';
import {
  WORKSHOP_API_NO_STORE_HEADERS,
  hasNoQueryParameters,
  workshopApiJsonErrorCodeSchema,
} from '@/app/workshop/api/_lib/http';
import { createEnvelopeSchema } from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';
import { workshopBrowserJsonResponse } from '@/platform/browser-json';
import type {
  SanitizedWorkshopError,
  WorkshopHttpFailureOutcome,
} from '@/platform/observability';

export const WORKSHOP_VALIDATION_HTTP_SCHEMA_VERSION =
  WorkshopValidationProtocolSchemaVersion;

const workshopValidationTransportErrorCodeSchema = z.union([
  workshopApiJsonErrorCodeSchema,
  z.enum([
    'AUTHENTICATION_REQUIRED',
    'FORBIDDEN',
    'NOT_FOUND',
    'SERVICE_UNAVAILABLE',
  ]),
]);

const workshopValidationHttpErrorCodeSchema = z.union([
  workshopValidationTransportErrorCodeSchema,
  workshopValidationErrorCodeSchema,
]);

export const workshopValidationHttpErrorSchemaV1 = createEnvelopeSchema(
  WORKSHOP_VALIDATION_HTTP_SCHEMA_VERSION,
  z.object({
    code: workshopValidationHttpErrorCodeSchema,
    message: z.string().min(1).max(256),
  }),
);

export type WorkshopValidationHttpErrorCode = z.infer<
  typeof workshopValidationHttpErrorCodeSchema
>;

type ErrorMapping = Readonly<{
  message: string;
  status: number;
}>;

const transportErrors: Readonly<Record<
  z.infer<typeof workshopValidationTransportErrorCodeSchema>,
  ErrorMapping
>> = Object.freeze({
  INVALID_REQUEST: {
    message: 'The Workshop validation request is invalid',
    status: 400,
  },
  PAYLOAD_TOO_LARGE: {
    message: 'The Workshop validation request is too large',
    status: 413,
  },
  UNSUPPORTED_MEDIA_TYPE: {
    message: 'The Workshop validation request media type is not supported',
    status: 415,
  },
  AUTHENTICATION_REQUIRED: {
    message: 'A verified Discord session is required',
    status: 401,
  },
  FORBIDDEN: {
    message: 'The Workshop validation operation is not permitted',
    status: 403,
  },
  NOT_FOUND: {
    message: 'The requested Workshop validation endpoint does not exist',
    status: 404,
  },
  SERVICE_UNAVAILABLE: {
    message: 'The Workshop validation service is temporarily unavailable',
    status: 503,
  },
});

const validationErrors: Readonly<Record<
  WorkshopValidationErrorCode,
  ErrorMapping
>> = Object.freeze({
  DRAFT_NOT_FOUND: {
    message: 'The requested Workshop draft does not exist',
    status: 404,
  },
  DRAFT_NOT_EDITABLE: {
    message: 'The requested Workshop draft is not editable',
    status: 409,
  },
  DRAFT_REVISION_CONFLICT: {
    message: 'The Workshop draft revision is stale',
    status: 409,
  },
  SOURCE_BINDING_INVALID: {
    message: 'The Workshop draft contains an invalid asset source',
    status: 422,
  },
  INHERITED_SOURCE_UNAVAILABLE: {
    message: 'An inherited Workshop asset is no longer available',
    status: 409,
  },
  CATALOG_SNAPSHOT_FAILED: {
    message: 'The trusted Workshop catalog is temporarily unavailable',
    status: 503,
  },
  VALIDATION_INFRASTRUCTURE_FAILED: {
    message: 'The Workshop validation run could not be completed',
    status: 503,
  },
  VALIDATION_RATE_LIMITED: {
    message: 'Workshop validation requests are too frequent',
    status: 429,
  },
  VALIDATION_CAPACITY_EXCEEDED: {
    message: 'Too many Workshop validation runs are queued or running',
    status: 429,
  },
  VALIDATION_SNAPSHOT_QUOTA_EXCEEDED: {
    message: 'The Workshop editable draft validation snapshot quota would be exceeded',
    status: 409,
  },
  VALIDATION_BLOCKED: {
    message: 'The Workshop draft does not pass the submission gate',
    status: 422,
  },
  VALIDATION_RUN_STALE: {
    message: 'The Workshop validation run is no longer current',
    status: 409,
  },
  VALIDATION_RUN_NOT_FOUND: {
    message: 'The requested Workshop validation run does not exist',
    status: 404,
  },
  SUBMISSION_CONFLICT: {
    message: 'The Workshop draft cannot be submitted in its current state',
    status: 409,
  },
  MUTABLE_DRAFT_QUOTA_EXCEEDED: {
    message: 'The Workshop unpublished content quota would be exceeded',
    status: 413,
  },
});

export const WORKSHOP_VALIDATION_NO_STORE_HEADERS = WORKSHOP_API_NO_STORE_HEADERS;

export function workshopSubmitDraftHttpResponse(
  outcome: SubmitDraftOutcomeV1,
): Response {
  const response = {
    schemaVersion: WORKSHOP_VALIDATION_HTTP_SCHEMA_VERSION,
    data: projectWorkshopAuthorSubmitDraftOutcomeTransport(outcome),
  };
  if (outcome.outcome === 'submitted') {
    return workshopBrowserJsonResponse(
      workshopAuthorSubmitDraftTransportResponseSchemaV1,
      response,
      {
      status: outcome.submission.changed ? 201 : 200,
      headers: WORKSHOP_VALIDATION_NO_STORE_HEADERS,
      },
    );
  }
  if (outcome.outcome === 'validation_blocked') {
    return workshopBrowserJsonResponse(
      workshopAuthorSubmitDraftTransportResponseSchemaV1,
      response,
      {
      status: 422,
      headers: WORKSHOP_VALIDATION_NO_STORE_HEADERS,
      },
    );
  }
  if (outcome.outcome === 'validation_failed') {
    return workshopBrowserJsonResponse(
      workshopAuthorSubmitDraftTransportResponseSchemaV1,
      response,
      {
      status: 503,
      headers: WORKSHOP_VALIDATION_NO_STORE_HEADERS,
      },
    );
  }
  return workshopBrowserJsonResponse(
    workshopAuthorSubmitDraftTransportResponseSchemaV1,
    response,
    {
    status: 202,
    headers: {
      ...WORKSHOP_VALIDATION_NO_STORE_HEADERS,
      Location: `/workshop/api/validation-runs/${outcome.run.validationRunId}`,
    },
    },
  );
}

export function workshopValidationHttpError(
  code: WorkshopValidationHttpErrorCode,
  status?: number,
): Response {
  const mapping = (
    validationErrors as Readonly<Partial<
      Record<WorkshopValidationHttpErrorCode, ErrorMapping>
    >>
  )[code]
    ?? transportErrors[code as keyof typeof transportErrors]
    ?? transportErrors.SERVICE_UNAVAILABLE;
  return workshopBrowserJsonResponse(workshopValidationHttpErrorSchemaV1, {
    schemaVersion: WORKSHOP_VALIDATION_HTTP_SCHEMA_VERSION,
    data: {
      code,
      message: mapping.message,
    },
  }, {
    status: status ?? mapping.status,
    headers: WORKSHOP_VALIDATION_NO_STORE_HEADERS,
  });
}

export function projectWorkshopValidationHttpError(
  error: unknown,
): WorkshopHttpFailureOutcome {
  let code: WorkshopValidationHttpErrorCode = 'SERVICE_UNAVAILABLE';
  let status: number | undefined;
  let errorProjection: SanitizedWorkshopError | undefined;
  if (error instanceof WorkshopValidationAdmissionError) {
    const admissionCode = error.code === 'VALIDATION_RATE_LIMITED'
      || error.code === 'VALIDATION_CAPACITY_EXCEEDED'
      || error.code === 'VALIDATION_INFRASTRUCTURE_FAILED'
      ? error.code
      : undefined;
    if (
      error.code === 'VALIDATION_RATE_LIMITED'
      || error.code === 'VALIDATION_CAPACITY_EXCEEDED'
    ) {
      code = error.code;
    }
    status = 429;
    const response = workshopValidationHttpError(code, status);
    response.headers.set(
      'Retry-After',
      String(Math.max(1, Math.ceil(error.retryAfterSeconds))),
    );
    return Object.freeze({
      response,
      code,
      status,
      errorProjection: {
        kind: 'WorkshopValidationAdmissionError',
        ...(admissionCode === undefined ? {} : { code: admissionCode }),
      },
    });
  }
  if (error instanceof WorkshopValidationError) {
    const candidate = String(error.code);
    const parsedCode = workshopValidationHttpErrorCodeSchema.safeParse(candidate);
    const mapping = (
      validationErrors as Readonly<Record<string, ErrorMapping | undefined>>
    )[candidate];
    if (parsedCode.success && mapping) {
      code = parsedCode.data;
      errorProjection = { kind: 'WorkshopValidationError', code };
    }
  }
  else if (error instanceof WorkshopIdentityError) {
    if (error.code === 'AUTHENTICATION_REQUIRED') {
      code = 'AUTHENTICATION_REQUIRED';
    }
    else if (error.code === 'PROFILE_BANNED' || error.code === 'FORBIDDEN') {
      code = 'FORBIDDEN';
    }
  }
  const response = workshopValidationHttpError(code, status);
  return Object.freeze({
    response,
    code,
    status: response.status,
    ...(errorProjection === undefined ? {} : { errorProjection }),
  });
}

export { hasNoQueryParameters };
