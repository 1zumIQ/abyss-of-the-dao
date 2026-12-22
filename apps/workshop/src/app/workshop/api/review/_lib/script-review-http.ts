import 'server-only';

import { SCRIPT_REVIEW_HTTP_ERROR_CODES } from '@daoyuan/script-review/domain/transport';
import { ScriptReviewRequestError } from '@daoyuan/script-review/server/retry';
import { createEnvelopeSchema } from '@daoyuan/schema/versioned-envelope';
import { workshopBrowserJsonResponse } from '@daoyuan/workshop-client/server/browser-json';
import { WorkshopIdentityError } from '@daoyuan/workshop-governance/identity/domain';
import { WorkshopMutationOutcomeUnknownError } from '@daoyuan/workshop-governance/identity/server/mutation-outcome';
import type { WorkshopHttpFailureOutcome } from '@daoyuan/workshop-observability/failure';
import { z } from 'zod';

import {
  WORKSHOP_API_NO_STORE_HEADERS,
  workshopApiErrorMapping,
  workshopApiIdentityErrorCode,
  workshopApiTransportErrorCodeSchema,
  workshopApiTransportErrors,
} from '@/app/workshop/api/_lib/http';

const workshopScriptReviewHttpErrorCodeSchema = z.union([
  workshopApiTransportErrorCodeSchema,
  z.enum(SCRIPT_REVIEW_HTTP_ERROR_CODES),
]);

const workshopScriptReviewHttpErrorSchemaV1 = createEnvelopeSchema(
  1,
  z.object({
    code: workshopScriptReviewHttpErrorCodeSchema,
    message: z.string().min(1).max(256),
    outcomeUnknown: z.boolean(),
  }),
);

type WorkshopScriptReviewHttpErrorCode = z.infer<typeof workshopScriptReviewHttpErrorCodeSchema>;

const transportErrors = workshopApiTransportErrors('script review', {
  NOT_FOUND: 'The requested Workshop submission does not exist',
});

const scriptReviewErrors = Object.freeze({
  SCRIPT_REVIEW_NOT_FOUND: {
    message: 'The Workshop script analysis attempt does not exist',
    status: 404,
  },
  SCRIPT_REVIEW_RETRY_CONFLICT: {
    message: 'The Workshop script analysis has changed and cannot be retried',
    status: 409,
  },
  SCRIPT_REVIEW_DATA_INTEGRITY_FAILED: {
    message: 'The Workshop script analysis data is temporarily unavailable',
    status: 503,
  },
});

export function workshopScriptReviewHttpError(
  code: WorkshopScriptReviewHttpErrorCode,
  status?: number,
  outcomeUnknown = false,
): Response {
  const mapping = workshopApiErrorMapping(code, scriptReviewErrors, transportErrors);
  return workshopBrowserJsonResponse(workshopScriptReviewHttpErrorSchemaV1, {
    schemaVersion: 1,
    data: { code, message: mapping.message, outcomeUnknown },
  }, {
    status: status ?? mapping.status,
    headers: WORKSHOP_API_NO_STORE_HEADERS,
  });
}

export function projectWorkshopScriptReviewHttpError(
  error: unknown,
): WorkshopHttpFailureOutcome {
  let code: WorkshopScriptReviewHttpErrorCode = 'SERVICE_UNAVAILABLE';
  const outcomeUnknown = error instanceof WorkshopMutationOutcomeUnknownError;
  if (error instanceof ScriptReviewRequestError) code = error.code;
  else if (error instanceof WorkshopIdentityError) {
    code = workshopApiIdentityErrorCode(error.code) ?? code;
  }
  const response = workshopScriptReviewHttpError(code, undefined, outcomeUnknown);
  return Object.freeze({
    response, code, status: response.status, ...(outcomeUnknown ? { outcome: 'unknown' as const } : {}),
  });
}
