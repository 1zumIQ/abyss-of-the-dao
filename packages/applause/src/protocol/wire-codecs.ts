import {
  createSingleVersionEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import * as z from 'zod';
import type {
  ApplauseCounts,
  ApplauseIncrement,
  ApplausePeriods,
  ApplauseWeeklyCharacter,
} from '@daoyuan/applause/domain';
import {
  APPLAUSE_ERROR_CODES,
  APPLAUSE_SCHEMA_VERSION,
  type ApplauseErrorCode,
} from './contracts';

const nonNegativeSafeIntegerSchema = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
const positiveSafeIntegerSchema = z.number().int().min(1).max(Number.MAX_SAFE_INTEGER);

const periodsSchema = z.object({
  day: z.string().min(1),
  week: z.string().min(1),
  month: z.string().min(1),
  year: z.string().min(1),
}) satisfies z.ZodType<ApplausePeriods>;

const weeklyPeriodsSchema = periodsSchema.pick({ week: true });

const countsSchema = z.object({
  day: nonNegativeSafeIntegerSchema,
  week: nonNegativeSafeIntegerSchema,
  month: nonNegativeSafeIntegerSchema,
  year: nonNegativeSafeIntegerSchema,
  total: nonNegativeSafeIntegerSchema,
}) satisfies z.ZodType<ApplauseCounts>;

const incrementSchema = z.object({
  characterId: positiveSafeIntegerSchema,
  delta: positiveSafeIntegerSchema,
}) satisfies z.ZodType<ApplauseIncrement>;

const weeklyCharacterSchema = z.object({
  characterId: positiveSafeIntegerSchema,
  week: nonNegativeSafeIntegerSchema,
}) satisfies z.ZodType<ApplauseWeeklyCharacter>;

const weeklyResponseDataSchema = z.object({
  asOf: z.string(),
  timezone: z.literal('Asia/Shanghai'),
  periods: weeklyPeriodsSchema,
  characters: z.array(weeklyCharacterSchema),
});

const rankingCharacterSchema = z.object({
  characterId: positiveSafeIntegerSchema,
  counts: countsSchema,
});

const rankingResponseDataSchema = weeklyResponseDataSchema.extend({
  periods: periodsSchema,
  characters: z.array(rankingCharacterSchema),
});

const postRequestDataSchema = z.object({
  increments: z.array(incrementSchema),
});

const postResponseDataSchema = z.object({
  appliedAt: z.string(),
  timezone: rankingResponseDataSchema.shape.timezone,
  periods: periodsSchema,
  applied: z.array(incrementSchema.extend({ counts: countsSchema })),
});

const errorResponseDataSchema = z.object({
  error: z.object({
    code: z.enum(APPLAUSE_ERROR_CODES),
    message: z.string(),
    retryAfterSeconds: positiveSafeIntegerSchema.optional(),
  }),
});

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

// Local snapshots carry the version alongside the data. Only the codecs write wire envelopes.
type Snapshot<Data> = { schemaVersion: typeof APPLAUSE_SCHEMA_VERSION } & Data;
export type ApplauseWeeklySnapshot = Snapshot<z.output<typeof weeklyResponseDataSchema>>;
export type ApplauseRankingResponse = Snapshot<z.output<typeof rankingResponseDataSchema>>;
export type ApplausePostRequest = Snapshot<z.output<typeof postRequestDataSchema>>;
export type ApplausePostResponse = Snapshot<z.output<typeof postResponseDataSchema>>;

export type EncodedApplauseWeeklyResponse = ReturnType<typeof applauseWeeklyResponseCodec.encode>;
export type EncodedApplauseRankingResponse = ReturnType<typeof applauseRankingResponseCodec.encode>;
export type EncodedApplausePostResponse = ReturnType<typeof applausePostResponseCodec.encode>;
export type EncodedApplauseErrorResponse = ReturnType<typeof applauseErrorResponseCodec.encode>;

const ERROR_MESSAGES: Record<ApplauseErrorCode, string> = {
  INVALID_REQUEST: "Invalid request format",
  METHOD_NOT_ALLOWED: "Request method is not supported",
  UNAUTHORIZED: "Sign in with Discord first",
  FORBIDDEN: "Request origin is not supported",
  PAYLOAD_TOO_LARGE: "Request body is too large",
  UNSUPPORTED_MEDIA_TYPE: "Only UTF-8 JSON is supported",
  RATE_LIMITED: "Too many requests",
  SERVICE_UNAVAILABLE: "Service is temporarily unavailable",
};

export function encodeApplauseErrorResponse(code: ApplauseErrorCode, retryAfterSeconds?: number) {
  return applauseErrorResponseCodec.encode({
    error: {
      code,
      message: ERROR_MESSAGES[code],
      ...(retryAfterSeconds === undefined ? {} : { retryAfterSeconds }),
    },
  });
}
