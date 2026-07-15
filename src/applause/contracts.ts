import type { PublishedVersionKey } from '@/modules/catalog/versioning';

export const APPLAUSE_SCHEMA_VERSION = 1 as const;
export const APPLAUSE_FEATURED_TOP_HEADER = 'X-Applause-Featured-Top';
export const APPLAUSE_FEATURED_TOP_HEADER_SCHEMA_VERSION = 1 as const;
export const APPLAUSE_MAX_WRITE_RETRY_AFTER_SECONDS = 172_800;
// A successful applause write must be observable through the complete
// write → Runtime Cache → CDN → active-client path within this budget.
export const APPLAUSE_FULL_CHAIN_FRESH_MS = 15_000;
// Reserve the final four seconds for a cache miss and one active client
// request. This keeps shared entries useful for up to eleven seconds while
// preventing cache age plus delivery time from exceeding the 15s contract.
export const APPLAUSE_CACHE_FRESHNESS_HEADROOM_MS = 4_000;
export const APPLAUSE_ORIGIN_AGE_HEADER = 'X-Applause-Origin-Age';
export const APPLAUSE_QUOTA_POLICY = 'applause-day' as const;
export const APPLAUSE_DAILY_QUOTA_THRESHOLD = 200;
export const APPLAUSE_MAX_BATCH_DELTA = 100;
// Keep accepting the terminal state produced by still-reachable older writers
// whose request cap was 200. The current writer can only produce up to 299.
export const APPLAUSE_DAILY_QUOTA_MAX_APPLIED = 399;
export const APPLAUSE_DAILY_QUOTA_MAX_RESET_SECONDS = 86_400;
export const APPLAUSE_FEATURED_TOP_LIMIT = 7;

export const APPLAUSE_PERIOD_KEYS = ['day', 'week', 'month', 'year'] as const;
export type ApplausePeriodKey = (typeof APPLAUSE_PERIOD_KEYS)[number];

export const APPLAUSE_RANKING_DIMENSIONS = [...APPLAUSE_PERIOD_KEYS, 'total'] as const;
export type ApplauseRankingDimension = (typeof APPLAUSE_RANKING_DIMENSIONS)[number];

export type ApplausePeriods = Record<ApplausePeriodKey, string>;

export type ApplauseWeeklyPeriods = Pick<ApplausePeriods, 'week'>;

export type ApplauseCounts = Record<ApplausePeriodKey | 'total', number>;

export type ApplauseIncrement = {
  characterId: number;
  delta: number;
};

export type ApplauseWeeklyCharacter = {
  characterId: number;
  week: number;
};

export type ApplauseFeaturedTopSource = 'previous' | 'current';

export type ApplauseFeaturedTop =
  | {
    state: 'ready';
    source: ApplauseFeaturedTopSource;
    weekId: string;
    characters: ApplauseWeeklyCharacter[];
  }
  | {
    state: 'unavailable';
  };

export type ApplauseFeaturedTopByVersion = Record<PublishedVersionKey, ApplauseFeaturedTop>;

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

export function isNonNegativeSafeInteger(value: unknown): value is number {
  return Number.isSafeInteger(value) && (value as number) >= 0;
}
