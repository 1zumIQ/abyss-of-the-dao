import 'server-only';

import {
  WorkshopReviewError,
  WorkshopReviewProtocolSchemaVersion,
  workshopReviewErrorCodeSchema,
  type WorkshopReviewErrorCode,
} from '@/modules/review/domain';
import { WorkshopIdentityError } from '@/modules/identity/domain';
import {
  WORKSHOP_API_NO_STORE_HEADERS,
  workshopApiJsonErrorCodeSchema,
} from '@/app/workshop/api/_lib/http';
import { createEnvelopeSchema } from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';
import { workshopBrowserJsonResponse } from '@/platform/browser-json';
import { WorkshopMutationOutcomeUnknownError } from '@/platform/mutation-outcome';
import type { WorkshopHttpFailureOutcome } from '@/platform/observability';

export const WORKSHOP_REVIEW_HTTP_SCHEMA_VERSION =
  WorkshopReviewProtocolSchemaVersion;

const workshopReviewTransportErrorCodeSchema = z.union([
  workshopApiJsonErrorCodeSchema,
  z.enum([
    'AUTHENTICATION_REQUIRED',
    'FORBIDDEN',
    'NOT_FOUND',
    'SERVICE_UNAVAILABLE',
  ]),
]);

const workshopReviewHttpErrorCodeSchema = z.union([
  workshopReviewTransportErrorCodeSchema,
  workshopReviewErrorCodeSchema,
]);

export const workshopReviewHttpErrorSchemaV1 = createEnvelopeSchema(
  WORKSHOP_REVIEW_HTTP_SCHEMA_VERSION,
  z.object({
    code: workshopReviewHttpErrorCodeSchema,
    message: z.string().min(1).max(256),
    outcomeUnknown: z.boolean(),
  }),
);

export type WorkshopReviewHttpErrorCode = z.infer<
  typeof workshopReviewHttpErrorCodeSchema
>;

type ErrorMapping = Readonly<{
  message: string;
  status: number;
}>;

const transportErrors: Readonly<Record<
  z.infer<typeof workshopReviewTransportErrorCodeSchema>,
  ErrorMapping
>> = Object.freeze({
  INVALID_REQUEST: {
    message: 'The Workshop review request is invalid',
    status: 400,
  },
  PAYLOAD_TOO_LARGE: {
    message: 'The Workshop review request is too large',
    status: 413,
  },
  UNSUPPORTED_MEDIA_TYPE: {
    message: 'The Workshop review request media type is not supported',
    status: 415,
  },
  AUTHENTICATION_REQUIRED: {
    message: 'A verified Discord session is required',
    status: 401,
  },
  FORBIDDEN: {
    message: 'The Workshop review operation is not permitted',
    status: 403,
  },
  NOT_FOUND: {
    message: 'The requested Workshop review endpoint does not exist',
    status: 404,
  },
  SERVICE_UNAVAILABLE: {
    message: 'The Workshop review service is temporarily unavailable',
    status: 503,
  },
});

const reviewErrors: Readonly<Record<WorkshopReviewErrorCode, ErrorMapping>> =
  Object.freeze({
    SUBMISSION_NOT_FOUND: {
      message: 'The requested Workshop submission does not exist',
      status: 404,
    },
    SUBMISSION_NOT_REVIEWABLE: {
      message: 'The Workshop submission is not reviewable',
      status: 409,
    },
    SUBMISSION_ALREADY_DECIDED: {
      message: 'The Workshop submission already has a different decision',
      status: 409,
    },
    SUBMISSION_SNAPSHOT_CONFLICT: {
      message: 'The Workshop submission snapshot has changed',
      status: 409,
    },
    REVIEW_FORBIDDEN: {
      message: 'The Workshop review operation is not permitted',
      status: 403,
    },
    REVIEW_OWNER_INELIGIBLE: {
      message: 'The Workshop MOD owner is not currently eligible to publish',
      status: 409,
    },
    REVIEW_DEPENDENCY_INVALID: {
      message: 'The Workshop submission dependencies are no longer publishable',
      status: 422,
    },
    REVIEW_FEEDBACK_LOCATOR_INVALID: {
      message: 'The Workshop review feedback does not target submitted content',
      status: 422,
    },
    REVIEW_REVISION_CONFLICT: {
      message: 'A revision already exists for this Workshop submission',
      status: 409,
    },
    REVIEW_DATA_INTEGRITY_FAILED: {
      message: 'The Workshop review data is temporarily unavailable',
      status: 503,
    },
    REVIEW_INFRASTRUCTURE_FAILED: {
      message: 'The Workshop review service is temporarily unavailable',
      status: 503,
    },
  });

export const WORKSHOP_REVIEW_NO_STORE_HEADERS = WORKSHOP_API_NO_STORE_HEADERS;

export const WORKSHOP_REVIEW_RAW_JSON_STREAM_CHUNK_BYTES = 64 * 1024;
const WORKSHOP_REVIEW_RAW_JSON_SECURITY_HEADERS = Object.freeze({
  ...WORKSHOP_REVIEW_NO_STORE_HEADERS,
  'Content-Security-Policy': "default-src 'none'; sandbox",
  'Cross-Origin-Resource-Policy': 'same-origin',
} satisfies Readonly<Record<string, string>>);

function createWorkshopReviewRawJsonStream(
  bytes: Uint8Array,
): ReadableStream<Uint8Array> {
  let offset = 0;
  return new ReadableStream<Uint8Array>({
    pull(controller) {
      if (offset === bytes.byteLength) {
        controller.close();
        return;
      }

      const nextOffset = Math.min(
        offset + WORKSHOP_REVIEW_RAW_JSON_STREAM_CHUNK_BYTES,
        bytes.byteLength,
      );
      controller.enqueue(bytes.subarray(offset, nextOffset));
      offset = nextOffset;
    },
  }, { highWaterMark: 0 });
}

/**
 * Streams a schema-checked, authenticated raw JSON document without applying
 * the browser/RSC JSON budget. The caller must keep this response out of React
 * state and provide the route-specific authorization.
 */
export function workshopReviewRawJsonResponse<Value>(
  schema: z.ZodType<Value>,
  input: unknown,
  init: ResponseInit = {},
): Response {
  const json = JSON.stringify(schema.parse(input));
  if (json === undefined) {
    throw new TypeError('Workshop review raw response must serialize to JSON');
  }

  const bytes = new TextEncoder().encode(json);
  const headers = new Headers(init.headers);
  for (const [name, value] of Object.entries(
    WORKSHOP_REVIEW_RAW_JSON_SECURITY_HEADERS,
  )) {
    headers.set(name, value);
  }
  headers.set('Content-Type', 'application/json; charset=utf-8');
  headers.set('Content-Length', String(bytes.byteLength));

  return new Response(createWorkshopReviewRawJsonStream(bytes), {
    ...init,
    headers,
  });
}

export function workshopReviewHeadResponse(
  request: Request,
  response: Response,
): Response {
  if (request.method !== 'HEAD') return response;
  return new Response(null, {
    status: response.status,
    statusText: response.statusText,
    headers: response.headers,
  });
}

export function workshopReviewHttpError(
  code: WorkshopReviewHttpErrorCode,
  status?: number,
  outcomeUnknown = false,
): Response {
  const mapping = (
    reviewErrors as Readonly<Partial<
      Record<WorkshopReviewHttpErrorCode, ErrorMapping>
    >>
  )[code]
    ?? transportErrors[code as keyof typeof transportErrors]
    ?? transportErrors.SERVICE_UNAVAILABLE;
  return workshopBrowserJsonResponse(workshopReviewHttpErrorSchemaV1, {
    schemaVersion: WORKSHOP_REVIEW_HTTP_SCHEMA_VERSION,
    data: {
      code,
      message: mapping.message,
      outcomeUnknown,
    },
  }, {
    status: status ?? mapping.status,
    headers: WORKSHOP_REVIEW_NO_STORE_HEADERS,
  });
}

export function projectWorkshopReviewHttpError(
  error: unknown,
): WorkshopHttpFailureOutcome {
  let code: WorkshopReviewHttpErrorCode = 'SERVICE_UNAVAILABLE';
  const outcomeUnknown = error instanceof WorkshopMutationOutcomeUnknownError;
  if (error instanceof WorkshopReviewError) {
    const parsedCode = workshopReviewErrorCodeSchema.safeParse(error.code);
    if (parsedCode.success) code = parsedCode.data;
  }
  else if (error instanceof WorkshopIdentityError) {
    if (error.code === 'AUTHENTICATION_REQUIRED') {
      code = 'AUTHENTICATION_REQUIRED';
    }
    else if (error.code === 'PROFILE_BANNED' || error.code === 'FORBIDDEN') {
      code = 'FORBIDDEN';
    }
  }
  const response = workshopReviewHttpError(code, undefined, outcomeUnknown);
  return Object.freeze({ response, code, status: response.status });
}
