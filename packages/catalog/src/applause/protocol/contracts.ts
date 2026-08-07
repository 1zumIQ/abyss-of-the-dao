import type {
  ApplauseCounts,
  ApplauseIncrement,
  ApplausePeriods,
  ApplauseWeeklyCharacter,
  ApplauseWeeklyPeriods,
} from '@daoyuan/catalog/applause/domain';

export * from '@daoyuan/catalog/applause/domain';

export const APPLAUSE_LEGACY_SCHEMA_VERSION = 1 as const;
export const APPLAUSE_SCHEMA_VERSION = 3 as const;
export const APPLAUSE_MAX_WRITE_RETRY_AFTER_SECONDS = 172_800;
// A successful applause write must be observable through the complete
// write -> Runtime Cache -> CDN -> active-client path within this budget.
export const APPLAUSE_FULL_CHAIN_FRESH_MS = 15_000;
// Reserve the final four seconds for a cache miss and one active client
// request. This keeps shared entries useful for up to eleven seconds while
// preventing cache age plus delivery time from exceeding the 15s contract.
export const APPLAUSE_CACHE_FRESHNESS_HEADROOM_MS = 4_000;
export const APPLAUSE_ORIGIN_AGE_HEADER = 'X-Applause-Origin-Age';

/** Normalized application DTO. Serialize only through the protocol encoders. */
export type ApplauseWeeklyResponse = {
  schemaVersion: typeof APPLAUSE_SCHEMA_VERSION;
  asOf: string;
  timezone: 'Asia/Shanghai';
  periods: ApplauseWeeklyPeriods;
  characters: ApplauseWeeklyCharacter[];
};

export type ApplauseWeeklyResponseData = Omit<ApplauseWeeklyResponse, 'schemaVersion'>;

export type ApplauseWeeklySnapshot = ApplauseWeeklyResponse;

export type ApplauseRankingCharacter = {
  characterId: number;
  counts: ApplauseCounts;
};

/** Normalized application DTO. Serialize only through the protocol encoders. */
export type ApplauseRankingResponse = {
  schemaVersion: typeof APPLAUSE_SCHEMA_VERSION;
  asOf: string;
  timezone: 'Asia/Shanghai';
  periods: ApplausePeriods;
  characters: ApplauseRankingCharacter[];
};

export type ApplauseRankingResponseData = Omit<ApplauseRankingResponse, 'schemaVersion'>;

/** Normalized application DTO. Serialize only through the protocol encoders. */
export type ApplausePostRequest = {
  schemaVersion: typeof APPLAUSE_SCHEMA_VERSION;
  increments: ApplauseIncrement[];
};

export type ApplausePostRequestData = Omit<ApplausePostRequest, 'schemaVersion'>;

export type ApplauseAppliedCharacter = ApplauseIncrement & {
  counts: ApplauseCounts;
};

/** Normalized application DTO. Serialize only through the protocol encoders. */
export type ApplausePostResponse = {
  schemaVersion: typeof APPLAUSE_SCHEMA_VERSION;
  appliedAt: string;
  timezone: 'Asia/Shanghai';
  periods: ApplausePeriods;
  applied: ApplauseAppliedCharacter[];
};

export type ApplausePostResponseData = Omit<ApplausePostResponse, 'schemaVersion'>;

export const APPLAUSE_ERROR_CODES = [
  'INVALID_REQUEST',
  'METHOD_NOT_ALLOWED',
  'UNAUTHORIZED',
  'FORBIDDEN',
  'PAYLOAD_TOO_LARGE',
  'UNSUPPORTED_MEDIA_TYPE',
  'RATE_LIMITED',
  'SERVICE_UNAVAILABLE',
] as const;

export type ApplauseErrorCode = (typeof APPLAUSE_ERROR_CODES)[number];

/** Normalized application DTO. Serialize only through the protocol encoders. */
export type ApplauseErrorResponse = {
  schemaVersion: typeof APPLAUSE_SCHEMA_VERSION;
  error: {
    code: ApplauseErrorCode;
    message: string;
    retryAfterSeconds?: number;
  };
};

export type ApplauseErrorResponseData = Omit<ApplauseErrorResponse, 'schemaVersion'>;
