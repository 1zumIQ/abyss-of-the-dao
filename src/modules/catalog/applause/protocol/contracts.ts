import type {
  ApplauseCounts,
  ApplauseFeaturedTopByVersion,
  ApplauseIncrement,
  ApplausePeriods,
  ApplauseWeeklyCharacter,
  ApplauseWeeklyPeriods,
} from '@/modules/catalog/applause/domain';

export * from '@/modules/catalog/applause/domain';

export const APPLAUSE_SCHEMA_VERSION = 1 as const;
export const APPLAUSE_FEATURED_TOP_HEADER = 'X-Applause-Featured-Top';
export const APPLAUSE_FEATURED_TOP_HEADER_SCHEMA_VERSION = 1 as const;
export const APPLAUSE_MAX_WRITE_RETRY_AFTER_SECONDS = 172_800;
// A successful applause write must be observable through the complete
// write -> Runtime Cache -> CDN -> active-client path within this budget.
export const APPLAUSE_FULL_CHAIN_FRESH_MS = 15_000;
// Reserve the final four seconds for a cache miss and one active client
// request. This keeps shared entries useful for up to eleven seconds while
// preventing cache age plus delivery time from exceeding the 15s contract.
export const APPLAUSE_CACHE_FRESHNESS_HEADROOM_MS = 4_000;
export const APPLAUSE_ORIGIN_AGE_HEADER = 'X-Applause-Origin-Age';

export type ApplauseWeeklyBaseResponse = {
  schemaVersion: typeof APPLAUSE_SCHEMA_VERSION;
  asOf: string;
  timezone: 'Asia/Shanghai';
  periods: ApplauseWeeklyPeriods;
  characters: ApplauseWeeklyCharacter[];
};

/**
 * Current rolling-deployment body. Keep the additive field until clients that
 * accept the five-key base body and versioned header have completed rollout.
 */
export type ApplauseWeeklyResponse = ApplauseWeeklyBaseResponse & {
  featuredTopByVersion: ApplauseFeaturedTopByVersion;
};

export type ApplauseWeeklySnapshot = ApplauseWeeklyResponse;

export type ApplauseFeaturedTopHeader = {
  schemaVersion: typeof APPLAUSE_FEATURED_TOP_HEADER_SCHEMA_VERSION;
  asOf: string;
  featuredTopByVersion: ApplauseFeaturedTopByVersion;
};

export type ApplauseRankingCharacter = {
  characterId: number;
  counts: ApplauseCounts;
};

export type ApplauseRankingResponse = {
  schemaVersion: typeof APPLAUSE_SCHEMA_VERSION;
  asOf: string;
  timezone: 'Asia/Shanghai';
  periods: ApplausePeriods;
  characters: ApplauseRankingCharacter[];
};

export type ApplausePostRequest = {
  schemaVersion: typeof APPLAUSE_SCHEMA_VERSION;
  increments: ApplauseIncrement[];
};

export type ApplauseAppliedCharacter = ApplauseIncrement & {
  counts: ApplauseCounts;
};

export type ApplausePostResponse = {
  schemaVersion: typeof APPLAUSE_SCHEMA_VERSION;
  appliedAt: string;
  timezone: 'Asia/Shanghai';
  periods: ApplausePeriods;
  applied: ApplauseAppliedCharacter[];
};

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

export type ApplauseErrorResponse = {
  schemaVersion: typeof APPLAUSE_SCHEMA_VERSION;
  error: {
    code: ApplauseErrorCode;
    message: string;
    retryAfterSeconds?: number;
  };
};
