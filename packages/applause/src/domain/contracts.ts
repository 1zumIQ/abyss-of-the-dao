export const APPLAUSE_QUOTA_POLICY = 'applause-day' as const;
export const APPLAUSE_CHARACTER_QUOTA_POLICY = 'applause-character-day' as const;
export const APPLAUSE_DAILY_QUOTA_THRESHOLD = 200;
/** Largest total delta of one write batch; it also bounds each of its increments. */
export const APPLAUSE_MAX_BATCH_DELTA = 100;
/** Most distinct characters one write batch may name. */
export const APPLAUSE_MAX_BATCH_CHARACTERS = 50;
// Keep accepting the terminal state produced by still-reachable older writers
// whose request cap was 200. The current writer can only produce up to 299.
export const APPLAUSE_DAILY_QUOTA_MAX_APPLIED = 399;
export const APPLAUSE_CHARACTER_DAILY_QUOTA_THRESHOLD = 80;
export const APPLAUSE_CHARACTER_DAILY_QUOTA_MAX_APPLIED = (
  APPLAUSE_CHARACTER_DAILY_QUOTA_THRESHOLD + APPLAUSE_MAX_BATCH_DELTA - 1
);
export const APPLAUSE_ACCOUNT_DAY_SCHEMA_VERSION = 2 as const;
export const APPLAUSE_DAILY_QUOTA_MAX_RESET_SECONDS = 86_400;
// Widening only: readers that still hold a seven-character payload keep every
// entry, and older clients render the first seven of a ten-character one.
export const APPLAUSE_FEATURED_TOP_LIMIT = 10;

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
    /** Producers emit positive weeks only; readers keep accepting `week >= 0`. */
    characters: ApplauseWeeklyCharacter[];
  }
  | {
    state: 'unavailable';
  };

/** Catalog version values are deliberately opaque inside Applause. */
export type ApplauseVersionKey = string;

export function isNonNegativeSafeInteger(value: unknown): value is number {
  return Number.isSafeInteger(value) && (value as number) >= 0;
}

/** Lifecycle of one client read of counts or rankings. */
export type ApplauseReadState = 'idle' | 'loading' | 'ready' | 'failed';
