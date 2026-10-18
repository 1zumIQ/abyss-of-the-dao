import {
  createEnvelopeSchema,
  createVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';
import {
  APPLAUSE_ERROR_CODES,
  APPLAUSE_FEATURED_TOP_HEADER_LEGACY_SCHEMA_VERSION,
  APPLAUSE_FEATURED_TOP_HEADER_SCHEMA_VERSION,
  APPLAUSE_LEGACY_SCHEMA_VERSION,
  APPLAUSE_SCHEMA_VERSION,
  type ApplauseErrorResponse,
  type ApplauseErrorResponseData,
  type ApplauseFeaturedTopHeader,
  type ApplauseFeaturedTopHeaderData,
  type ApplausePostRequestData,
  type ApplausePostResponse,
  type ApplausePostResponseData,
  type ApplauseRankingResponse,
  type ApplauseRankingResponseData,
  type ApplauseWeeklyResponse,
  type ApplauseWeeklyResponseData,
} from './contracts';

type ApplauseWeeklyWireData = Omit<ApplauseWeeklyResponseData, 'featuredTopByVersion'> & {
  featuredTopByVersion: Record<string, unknown>;
};

type ApplauseFeaturedTopHeaderWireData = Omit<
  ApplauseFeaturedTopHeaderData,
  'featuredTopByVersion'
> & {
  featuredTopByVersion: Record<string, unknown>;
};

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

const featuredTopByVersionSchema = z.record(z.string(), z.unknown());

const weeklyResponseDataSchema = z.object({
  asOf: z.string(),
  timezone: z.literal('Asia/Shanghai'),
  periods: weeklyPeriodsSchema,
  characters: z.array(weeklyCharacterSchema),
  featuredTopByVersion: featuredTopByVersionSchema.default({}),
}) satisfies z.ZodType<ApplauseWeeklyWireData>;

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

const featuredTopHeaderDataSchema = z.object({
  asOf: z.string(),
  featuredTopByVersion: featuredTopByVersionSchema,
}) satisfies z.ZodType<ApplauseFeaturedTopHeaderWireData>;

const weeklyCurrentSchema = createEnvelopeSchema(
  APPLAUSE_SCHEMA_VERSION,
  weeklyResponseDataSchema,
);
const weeklyLegacySchema = weeklyResponseDataSchema.extend({
  schemaVersion: z.literal(APPLAUSE_LEGACY_SCHEMA_VERSION),
});

export const applauseWeeklyResponseCodec = createVersionedEnvelopeCodec({
  schemaVersion: APPLAUSE_SCHEMA_VERSION,
  dataSchema: weeklyResponseDataSchema,
  persistedSchema: z.discriminatedUnion('schemaVersion', [
    weeklyLegacySchema,
    weeklyCurrentSchema,
  ]),
  migrate: (persisted) => {
    if (persisted.schemaVersion === APPLAUSE_SCHEMA_VERSION) return persisted.data;
    const data = { ...persisted };
    Reflect.deleteProperty(data, 'schemaVersion');
    return data;
  },
});

const rankingCurrentSchema = createEnvelopeSchema(
  APPLAUSE_SCHEMA_VERSION,
  rankingResponseDataSchema,
);
const rankingLegacySchema = rankingResponseDataSchema.extend({
  schemaVersion: z.literal(APPLAUSE_LEGACY_SCHEMA_VERSION),
});

export const applauseRankingResponseCodec = createVersionedEnvelopeCodec({
  schemaVersion: APPLAUSE_SCHEMA_VERSION,
  dataSchema: rankingResponseDataSchema,
  persistedSchema: z.discriminatedUnion('schemaVersion', [
    rankingLegacySchema,
    rankingCurrentSchema,
  ]),
  migrate: (persisted) => {
    if (persisted.schemaVersion === APPLAUSE_SCHEMA_VERSION) return persisted.data;
    const data = { ...persisted };
    Reflect.deleteProperty(data, 'schemaVersion');
    return data;
  },
});

const postRequestCurrentSchema = createEnvelopeSchema(
  APPLAUSE_SCHEMA_VERSION,
  postRequestDataSchema,
);
const postRequestLegacySchema = postRequestDataSchema.extend({
  schemaVersion: z.literal(APPLAUSE_LEGACY_SCHEMA_VERSION),
});

export const applausePostRequestCodec = createVersionedEnvelopeCodec({
  schemaVersion: APPLAUSE_SCHEMA_VERSION,
  dataSchema: postRequestDataSchema,
  persistedSchema: z.discriminatedUnion('schemaVersion', [
    postRequestLegacySchema,
    postRequestCurrentSchema,
  ]),
  migrate: (persisted) => {
    if (persisted.schemaVersion === APPLAUSE_SCHEMA_VERSION) return persisted.data;
    const data = { ...persisted };
    Reflect.deleteProperty(data, 'schemaVersion');
    return data;
  },
});

const postResponseCurrentSchema = createEnvelopeSchema(
  APPLAUSE_SCHEMA_VERSION,
  postResponseDataSchema,
);
const postResponseLegacySchema = postResponseDataSchema.extend({
  schemaVersion: z.literal(APPLAUSE_LEGACY_SCHEMA_VERSION),
});

export const applausePostResponseCodec = createVersionedEnvelopeCodec({
  schemaVersion: APPLAUSE_SCHEMA_VERSION,
  dataSchema: postResponseDataSchema,
  persistedSchema: z.discriminatedUnion('schemaVersion', [
    postResponseLegacySchema,
    postResponseCurrentSchema,
  ]),
  migrate: (persisted) => {
    if (persisted.schemaVersion === APPLAUSE_SCHEMA_VERSION) return persisted.data;
    const data = { ...persisted };
    Reflect.deleteProperty(data, 'schemaVersion');
    return data;
  },
});

const errorCurrentSchema = createEnvelopeSchema(
  APPLAUSE_SCHEMA_VERSION,
  errorResponseDataSchema,
);
const errorLegacySchema = errorResponseDataSchema.extend({
  schemaVersion: z.literal(APPLAUSE_LEGACY_SCHEMA_VERSION),
});

export const applauseHttpResponseSchema = z.union([
  weeklyCurrentSchema,
  rankingCurrentSchema,
  postResponseCurrentSchema,
  errorCurrentSchema,
]);

export const applauseErrorResponseCodec = createVersionedEnvelopeCodec({
  schemaVersion: APPLAUSE_SCHEMA_VERSION,
  dataSchema: errorResponseDataSchema,
  persistedSchema: z.discriminatedUnion('schemaVersion', [
    errorLegacySchema,
    errorCurrentSchema,
  ]),
  migrate: (persisted) => {
    if (persisted.schemaVersion === APPLAUSE_SCHEMA_VERSION) return persisted.data;
    const data = { ...persisted };
    Reflect.deleteProperty(data, 'schemaVersion');
    return data;
  },
});

const featuredTopHeaderCurrentSchema = createEnvelopeSchema(
  APPLAUSE_FEATURED_TOP_HEADER_SCHEMA_VERSION,
  featuredTopHeaderDataSchema,
);
const featuredTopHeaderLegacySchema = featuredTopHeaderDataSchema.extend({
  schemaVersion: z.literal(APPLAUSE_FEATURED_TOP_HEADER_LEGACY_SCHEMA_VERSION),
});

export const applauseFeaturedTopHeaderCodec = createVersionedEnvelopeCodec({
  schemaVersion: APPLAUSE_FEATURED_TOP_HEADER_SCHEMA_VERSION,
  dataSchema: featuredTopHeaderDataSchema,
  persistedSchema: z.discriminatedUnion('schemaVersion', [
    featuredTopHeaderLegacySchema,
    featuredTopHeaderCurrentSchema,
  ]),
  migrate: (persisted) => {
    if (persisted.schemaVersion === APPLAUSE_FEATURED_TOP_HEADER_SCHEMA_VERSION) {
      return persisted.data;
    }
    const data = { ...persisted };
    Reflect.deleteProperty(data, 'schemaVersion');
    return data;
  },
});

export function encodeApplauseWeeklyResponse(response: ApplauseWeeklyResponse) {
  return applauseWeeklyResponseCodec.encode({
    asOf: response.asOf,
    timezone: response.timezone,
    periods: response.periods,
    characters: response.characters,
    featuredTopByVersion: response.featuredTopByVersion,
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

export function encodeApplauseFeaturedTopHeader(header: ApplauseFeaturedTopHeader) {
  return applauseFeaturedTopHeaderCodec.encode({
    asOf: header.asOf,
    featuredTopByVersion: header.featuredTopByVersion,
  });
}

export type EncodedApplauseWeeklyResponse = ReturnType<typeof encodeApplauseWeeklyResponse>;
export type EncodedApplauseRankingResponse = ReturnType<typeof encodeApplauseRankingResponse>;
export type EncodedApplausePostRequest = ReturnType<typeof encodeApplausePostRequest>;
export type EncodedApplausePostResponse = ReturnType<typeof encodeApplausePostResponse>;
export type EncodedApplauseErrorResponse = ReturnType<typeof encodeApplauseErrorResponse>;
export type EncodedApplauseFeaturedTopHeader = ReturnType<
  typeof encodeApplauseFeaturedTopHeader
>;
