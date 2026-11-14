import 'server-only';

import {
  workshopAuthorSubmitDraftTransportResponseSchemaV1,
  WorkshopValidationProtocolSchemaVersion,
  WorkshopValidationError,
  workshopValidationErrorCodeSchema,
  type SubmitDraftOutcomeV1,
  type WorkshopValidationErrorCode,
} from '@daoyuan/validation/domain';
import {
  projectWorkshopAuthorSubmitDraftOutcomeTransport,
} from '@daoyuan/validation/server/author-transport';
import {
  WorkshopValidationAdmissionError,
} from '@daoyuan/validation/server/admission-error';
import { WorkshopIdentityError } from '@daoyuan/workshop-governance/identity/domain';
import {
  WORKSHOP_API_NO_STORE_HEADERS,
  hasNoQueryParameters,
  workshopApiErrorMapping,
  workshopApiIdentityErrorCode,
  workshopApiTransportErrorCodeSchema,
  workshopApiTransportErrors,
  type WorkshopApiErrorMapping,
} from '@/app/workshop/api/_lib/http';
import { createEnvelopeSchema } from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';
import { workshopBrowserJsonResponse } from '@daoyuan/workshop-client/server/browser-json';
import type { WorkshopHttpFailureOutcome } from '@daoyuan/workshop-observability/failure';
import type { SanitizedWorkshopError } from '@daoyuan/workshop-observability/failure/contract';

export const WORKSHOP_VALIDATION_HTTP_SCHEMA_VERSION =
  WorkshopValidationProtocolSchemaVersion;

const workshopValidationHttpErrorCodeSchema = z.union([
  workshopApiTransportErrorCodeSchema,
  workshopValidationErrorCodeSchema,
]);

export const workshopValidationHttpErrorSchemaV1 = createEnvelopeSchema(
  WORKSHOP_VALIDATION_HTTP_SCHEMA_VERSION,
  z.object({
    code: workshopValidationHttpErrorCodeSchema,
    message: z.string().min(1).max(256),
  }),
);

type WorkshopValidationHttpErrorCode = z.infer<
  typeof workshopValidationHttpErrorCodeSchema
>;

const transportErrors = workshopApiTransportErrors('validation');

const validationErrors: Readonly<Record<
  WorkshopValidationErrorCode,
  WorkshopApiErrorMapping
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
      headers: WORKSHOP_API_NO_STORE_HEADERS,
      },
    );
  }
  if (outcome.outcome === 'validation_blocked') {
    return workshopBrowserJsonResponse(
      workshopAuthorSubmitDraftTransportResponseSchemaV1,
      response,
      {
      status: 422,
      headers: WORKSHOP_API_NO_STORE_HEADERS,
      },
    );
  }
  if (outcome.outcome === 'validation_failed') {
    return workshopBrowserJsonResponse(
      workshopAuthorSubmitDraftTransportResponseSchemaV1,
      response,
      {
      status: 503,
      headers: WORKSHOP_API_NO_STORE_HEADERS,
      },
    );
  }
  return workshopBrowserJsonResponse(
    workshopAuthorSubmitDraftTransportResponseSchemaV1,
    response,
    {
    status: 202,
    headers: {
      ...WORKSHOP_API_NO_STORE_HEADERS,
      Location: `/workshop/api/validation-runs/${outcome.run.validationRunId}`,
    },
    },
  );
}

export function workshopValidationHttpError(
  code: WorkshopValidationHttpErrorCode,
  status?: number,
): Response {
  const mapping = workshopApiErrorMapping(code, validationErrors, transportErrors);
  return workshopBrowserJsonResponse(workshopValidationHttpErrorSchemaV1, {
    schemaVersion: WORKSHOP_VALIDATION_HTTP_SCHEMA_VERSION,
    data: {
      code,
      message: mapping.message,
    },
  }, {
    status: status ?? mapping.status,
    headers: WORKSHOP_API_NO_STORE_HEADERS,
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
      validationErrors as Readonly<Record<string, WorkshopApiErrorMapping | undefined>>
    )[candidate];
    if (parsedCode.success && mapping) {
      code = parsedCode.data;
      errorProjection = { kind: 'WorkshopValidationError', code };
    }
  }
  else if (error instanceof WorkshopIdentityError) {
    code = workshopApiIdentityErrorCode(error.code) ?? code;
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
