import 'server-only';

import {
  submitDraftResponseSchemaV1,
  WorkshopValidationProtocolSchemaVersion,
  WorkshopValidationError,
  workshopValidationErrorCodeSchema,
  type SubmitDraftOutcomeV1,
  type WorkshopValidationErrorCode,
} from '@/modules/validation/domain';
import { WorkshopIdentityError } from '@/modules/identity/domain';
import {
  WORKSHOP_API_NO_STORE_HEADERS,
  hasNoQueryParameters,
  parseWorkshopJson,
  workshopApiJsonErrorCodeSchema,
  type ParsedWorkshopJson,
} from '@/app/workshop/api/_lib/http';
import { createEnvelopeSchema } from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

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
  z.strictObject({
    code: workshopValidationHttpErrorCodeSchema,
    message: z.string().min(1).max(256),
  }),
).strict();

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
});

export const WORKSHOP_VALIDATION_NO_STORE_HEADERS = WORKSHOP_API_NO_STORE_HEADERS;

export function workshopSubmitDraftHttpResponse(
  outcome: SubmitDraftOutcomeV1,
): Response {
  const response = submitDraftResponseSchemaV1.parse({
    schemaVersion: WORKSHOP_VALIDATION_HTTP_SCHEMA_VERSION,
    data: outcome,
  });
  if (outcome.outcome === 'submitted') {
    return Response.json(response, {
      status: outcome.submission.changed ? 201 : 200,
      headers: WORKSHOP_VALIDATION_NO_STORE_HEADERS,
    });
  }
  if (outcome.outcome === 'validation_blocked') {
    return Response.json(response, {
      status: 422,
      headers: WORKSHOP_VALIDATION_NO_STORE_HEADERS,
    });
  }
  if (outcome.outcome === 'validation_failed') {
    return Response.json(response, {
      status: 503,
      headers: WORKSHOP_VALIDATION_NO_STORE_HEADERS,
    });
  }
  return Response.json(response, {
    status: 202,
    headers: {
      ...WORKSHOP_VALIDATION_NO_STORE_HEADERS,
      Location: `/workshop/api/validation-runs/${outcome.run.validationRunId}`,
    },
  });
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
  return Response.json(workshopValidationHttpErrorSchemaV1.parse({
    schemaVersion: WORKSHOP_VALIDATION_HTTP_SCHEMA_VERSION,
    data: {
      code,
      message: mapping.message,
    },
  }), {
    status: status ?? mapping.status,
    headers: WORKSHOP_VALIDATION_NO_STORE_HEADERS,
  });
}

export function mapWorkshopValidationHttpError(error: unknown): Response {
  if (error instanceof WorkshopValidationError) {
    const code = String(error.code);
    const parsedCode = workshopValidationHttpErrorCodeSchema.safeParse(code);
    const mapping = (
      validationErrors as Readonly<Record<string, ErrorMapping | undefined>>
    )[code];
    if (parsedCode.success && mapping) {
      return workshopValidationHttpError(parsedCode.data);
    }
  }
  if (error instanceof WorkshopIdentityError) {
    if (error.code === 'AUTHENTICATION_REQUIRED') {
      return workshopValidationHttpError('AUTHENTICATION_REQUIRED');
    }
    if (error.code === 'PROFILE_BANNED' || error.code === 'FORBIDDEN') {
      return workshopValidationHttpError('FORBIDDEN');
    }
  }
  return workshopValidationHttpError('SERVICE_UNAVAILABLE');
}

export type ParsedWorkshopValidationJson<Value> = ParsedWorkshopJson<Value>;

export const parseWorkshopValidationJson = parseWorkshopJson;
export { hasNoQueryParameters };
