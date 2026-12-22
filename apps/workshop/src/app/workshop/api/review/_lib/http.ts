import 'server-only';

import {
  WorkshopReviewError,
  WorkshopReviewProtocolSchemaVersion,
  workshopReviewErrorCodeSchema,
  reviewSubmissionEntryRawTransportCodec,
  type ReviewSubmissionEntryRawTransport,
  type WorkshopReviewErrorCode,
} from '@daoyuan/review/domain';
import { ReviewDecisionAnalysisRejectedError } from '@daoyuan/review/server/decision-participant';
import { WorkshopIdentityError } from '@daoyuan/workshop-governance/identity/domain';
import {
  WORKSHOP_API_NO_STORE_HEADERS,
  workshopApiErrorMapping,
  workshopApiIdentityErrorCode,
  workshopApiTransportErrorCodeSchema,
  workshopApiTransportErrors,
  type WorkshopApiErrorMapping,
} from '@/app/workshop/api/_lib/http';
import { createEnvelopeSchema } from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';
import { workshopBrowserJsonResponse } from '@daoyuan/workshop-client/server/browser-json';
import { WorkshopMutationOutcomeUnknownError } from '@daoyuan/workshop-governance/identity/server/mutation-outcome';
import type { WorkshopHttpFailureOutcome } from '@daoyuan/workshop-observability/failure';

const workshopReviewHttpErrorCodeSchema = z.union([
  workshopApiTransportErrorCodeSchema,
  workshopReviewErrorCodeSchema,
]);

export const workshopReviewHttpErrorSchemaV1 = createEnvelopeSchema(
  WorkshopReviewProtocolSchemaVersion,
  z.object({
    code: workshopReviewHttpErrorCodeSchema,
    message: z.string().min(1).max(256),
    outcomeUnknown: z.boolean(),
  }),
);

type WorkshopReviewHttpErrorCode = z.infer<
  typeof workshopReviewHttpErrorCodeSchema
>;

const transportErrors = workshopApiTransportErrors('review');

const reviewErrors: Readonly<Record<WorkshopReviewErrorCode, WorkshopApiErrorMapping>> =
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

const WORKSHOP_REVIEW_RAW_JSON_STREAM_CHUNK_BYTES = 64 * 1024;
const WORKSHOP_REVIEW_RAW_JSON_SECURITY_HEADERS = Object.freeze({
  ...WORKSHOP_API_NO_STORE_HEADERS,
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
export function workshopReviewRawJsonResponse(
  entry: ReviewSubmissionEntryRawTransport,
  init: ResponseInit = {},
): Response {
  // openSubmissionEntry has already checked the native document and raw transport projection.
  const json = JSON.stringify({ schemaVersion: reviewSubmissionEntryRawTransportCodec.schemaVersion, data: entry });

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
  const mapping = workshopApiErrorMapping(code, reviewErrors, transportErrors);
  return workshopBrowserJsonResponse(workshopReviewHttpErrorSchemaV1, {
    schemaVersion: WorkshopReviewProtocolSchemaVersion,
    data: {
      code,
      message: mapping.message,
      outcomeUnknown,
    },
  }, {
    status: status ?? mapping.status,
    headers: WORKSHOP_API_NO_STORE_HEADERS,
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
  // A decision naming an analysis view its submission never had is a malformed request.
  else if (error instanceof ReviewDecisionAnalysisRejectedError) code = 'INVALID_REQUEST';
  else if (error instanceof WorkshopIdentityError) {
    code = workshopApiIdentityErrorCode(error.code) ?? code;
  }
  const response = workshopReviewHttpError(code, undefined, outcomeUnknown);
  return Object.freeze({
    response, code, status: response.status, ...(outcomeUnknown ? { outcome: 'unknown' as const } : {}),
  });
}

/** Why a Review request without a usable actor is rejected. */
export const reviewActorDenials = Object.freeze({
  authenticationRequired: 'A verified Discord session is required for Workshop review',
  forbidden: 'Workshop review permission is required',
});
