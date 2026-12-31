import { createEnvelopeSchema } from '@daoyuan/schema/versioned-envelope';
import * as z from 'zod';

import { scriptReviewBypassedStagesSchema } from './attempt';

const ScriptReviewHttpSchemaVersion = 1 as const;

/** The private Review API resource for one submission's advisory analysis view. */
export function scriptReviewAnalysisApiPath(submissionId: string): string {
  return `/workshop/api/review/submissions/${encodeURIComponent(submissionId)}/script-review`;
}

/** Administrators start a retry of the latest failed analysis attempt here. */
export function scriptReviewRetryApiPath(submissionId: string): string {
  return `${scriptReviewAnalysisApiPath(submissionId)}/attempts`;
}

/**
 * Retries the attempt the administrator saw fail. The client request ID
 * becomes the new attempt's ID, so a replay returns the same attempt.
 */
export const scriptReviewRetryCommandSchemaV1 = createEnvelopeSchema(
  ScriptReviewHttpSchemaVersion,
  z.object({
    clientRequestId: z.uuidv7(),
    afterAttemptId: z.uuidv7(),
    bypassedStages: scriptReviewBypassedStagesSchema,
  }),
);

export const scriptReviewRetryResponseSchemaV1 = createEnvelopeSchema(
  ScriptReviewHttpSchemaVersion,
  z.object({
    attemptId: z.uuidv7(),
    /** `false` when the same request was admitted earlier. */
    changed: z.boolean(),
    bypassedStages: scriptReviewBypassedStagesSchema,
  }),
);

/** Script Review's own HTTP error codes, beside the shared Workshop request errors. */
export const SCRIPT_REVIEW_HTTP_ERROR_CODES = [
  'SCRIPT_REVIEW_NOT_FOUND',
  'SCRIPT_REVIEW_RETRY_CONFLICT',
  'SCRIPT_REVIEW_DATA_INTEGRITY_FAILED',
] as const;

export type ScriptReviewHttpErrorCode = typeof SCRIPT_REVIEW_HTTP_ERROR_CODES[number];
export type ScriptReviewRetryCommandDataV1 = z.infer<typeof scriptReviewRetryCommandSchemaV1>['data'];
export type ScriptReviewRetryResponseDataV1 = z.infer<typeof scriptReviewRetryResponseSchemaV1>['data'];
