import {
  createSingleVersionEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';
import {
  APPLAUSE_ERROR_CODES,
  APPLAUSE_SCHEMA_VERSION,
  type ApplauseErrorResponse,
  type ApplauseErrorResponseData,
  type ApplausePostRequestData,
  type ApplausePostResponse,
  type ApplausePostResponseData,
  type ApplauseRankingResponse,
  type ApplauseRankingResponseData,
  type ApplauseWeeklyResponse,
  type ApplauseWeeklyResponseData,
} from './contracts';

const nonNegativeSafeIntegerSchema = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
const positiveSafeIntegerSchema = z.number().int().min(1).max(Number.MAX_SAFE_INTEGER);

const periodsSchema = z.object({
  day: z.string().min(1),
  week: z.string().min(1),
  month: z.string().min(1),
  year: z.string().min(1),
});

const weeklyPeriodsSchema = periodsSchema.pick({ week: true });

const countsSchema = z.object({
  day: nonNegativeSafeIntegerSchema,
  week: nonNegativeSafeIntegerSchema,
  month: nonNegativeSafeIntegerSchema,
  year: nonNegativeSafeIntegerSchema,
  total: nonNegativeSafeIntegerSchema,
});

const incrementSchema = z.object({
  characterId: positiveSafeIntegerSchema,
  delta: positiveSafeIntegerSchema,
});

const weeklyCharacterSchema = z.object({
  characterId: positiveSafeIntegerSchema,
  week: nonNegativeSafeIntegerSchema,
});

const weeklyResponseDataSchema = z.object({
  asOf: z.string(),
  timezone: z.literal('Asia/Shanghai'),
  periods: weeklyPeriodsSchema,
  characters: z.array(weeklyCharacterSchema),
}) satisfies z.ZodType<ApplauseWeeklyResponseData>;

const rankingCharacterSchema = z.object({
  characterId: positiveSafeIntegerSchema,
  counts: countsSchema,
});

const rankingResponseDataSchema = z.object({
  asOf: z.string(),
  timezone: z.literal('Asia/Shanghai'),
  periods: periodsSchema,
  characters: z.array(rankingCharacterSchema),
}) satisfies z.ZodType<ApplauseRankingResponseData>;

const postRequestDataSchema = z.object({
  increments: z.array(incrementSchema),
}) satisfies z.ZodType<ApplausePostRequestData>;

const postResponseDataSchema = z.object({
  appliedAt: z.string(),
  timezone: z.literal('Asia/Shanghai'),
  periods: periodsSchema,
  applied: z.array(incrementSchema.extend({ counts: countsSchema })),
}) satisfies z.ZodType<ApplausePostResponseData>;

const errorResponseDataSchema = z.object({
  error: z.object({
    code: z.enum(APPLAUSE_ERROR_CODES),
    message: z.string(),
    retryAfterSeconds: positiveSafeIntegerSchema.optional(),
  }),
}) satisfies z.ZodType<ApplauseErrorResponseData>;

// Every Applause HTTP body is current-only; see the README lineage rows.
export const applauseWeeklyResponseCodec = createSingleVersionEnvelopeCodec({
  schemaVersion: APPLAUSE_SCHEMA_VERSION,
  dataSchema: weeklyResponseDataSchema,
});

export const applauseRankingResponseCodec = createSingleVersionEnvelopeCodec({
  schemaVersion: APPLAUSE_SCHEMA_VERSION,
  dataSchema: rankingResponseDataSchema,
});

export const applausePostResponseCodec = createSingleVersionEnvelopeCodec({
  schemaVersion: APPLAUSE_SCHEMA_VERSION,
  dataSchema: postResponseDataSchema,
});

export const applauseErrorResponseCodec = createSingleVersionEnvelopeCodec({
  schemaVersion: APPLAUSE_SCHEMA_VERSION,
  dataSchema: errorResponseDataSchema,
});

export const applauseHttpResponseSchema = z.union([
  applauseWeeklyResponseCodec.currentSchema,
  applauseRankingResponseCodec.currentSchema,
  applausePostResponseCodec.currentSchema,
  applauseErrorResponseCodec.currentSchema,
]);

export const applausePostRequestCodec = createSingleVersionEnvelopeCodec({
  schemaVersion: APPLAUSE_SCHEMA_VERSION,
  dataSchema: postRequestDataSchema,
});

export function encodeApplauseWeeklyResponse(response: ApplauseWeeklyResponse) {
  return applauseWeeklyResponseCodec.encode({
    asOf: response.asOf,
    timezone: response.timezone,
    periods: response.periods,
    characters: response.characters,
  });
}

export function encodeApplauseRankingResponse(response: ApplauseRankingResponse) {
  return applauseRankingResponseCodec.encode({
    asOf: response.asOf,
    timezone: response.timezone,
    periods: response.periods,
    characters: response.characters,
  });
}

export function encodeApplausePostRequest(request: ApplausePostRequestData) {
  return applausePostRequestCodec.encode(request);
}

export function encodeApplausePostResponse(response: ApplausePostResponse) {
  return applausePostResponseCodec.encode({
    appliedAt: response.appliedAt,
    timezone: response.timezone,
    periods: response.periods,
    applied: response.applied,
  });
}

export function encodeApplauseErrorResponse(response: ApplauseErrorResponse) {
  return applauseErrorResponseCodec.encode({ error: response.error });
}

export type EncodedApplauseWeeklyResponse = ReturnType<typeof encodeApplauseWeeklyResponse>;
export type EncodedApplauseRankingResponse = ReturnType<typeof encodeApplauseRankingResponse>;
export type EncodedApplausePostResponse = ReturnType<typeof encodeApplausePostResponse>;
export type EncodedApplauseErrorResponse = ReturnType<typeof encodeApplauseErrorResponse>;
