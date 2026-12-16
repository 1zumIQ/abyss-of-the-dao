import type {
  ApplauseCounts,
  ApplauseIncrement,
  ApplausePeriods,
  ApplauseWeeklyCharacter,
  ApplauseWeeklyPeriods,
} from '@daoyuan/applause/domain';

export const APPLAUSE_SCHEMA_VERSION = 3 as const;
export const APPLAUSE_MAX_WRITE_RETRY_AFTER_SECONDS = 172_800;
export {
  LIVE_STATS_FRESHNESS_MS as APPLAUSE_FULL_CHAIN_FRESH_MS,
  LIVE_STATS_HEADROOM_MS as APPLAUSE_CACHE_FRESHNESS_HEADROOM_MS,
} from '@daoyuan/cache/live-stats';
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
