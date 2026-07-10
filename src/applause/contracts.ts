export const APPLAUSE_SCHEMA_VERSION = 1 as const;
export const APPLAUSE_MAX_WRITE_RETRY_AFTER_SECONDS = 172_800;

export const APPLAUSE_PERIOD_KEYS = ['day', 'week', 'month', 'year'] as const;
export type ApplausePeriodKey = (typeof APPLAUSE_PERIOD_KEYS)[number];

export type ApplausePeriods = Record<ApplausePeriodKey, string>;

export type ApplauseWeeklyPeriods = Pick<ApplausePeriods, 'week'>;

export type ApplauseCounts = Record<ApplausePeriodKey | 'total', number>;

export type ApplauseIncrement = {
  characterId: number;
  delta: number;
};

export type ApplauseBulkCharacter = {
  characterId: number;
  name: string;
  week: number;
};

export type ApplauseBulkResponse = {
  schemaVersion: typeof APPLAUSE_SCHEMA_VERSION;
  asOf: string;
  timezone: 'Asia/Shanghai';
  periods: ApplauseWeeklyPeriods;
  characters: ApplauseBulkCharacter[];
};

export type ApplauseCharacterResponse = {
  schemaVersion: typeof APPLAUSE_SCHEMA_VERSION;
  asOf: string;
  timezone: 'Asia/Shanghai';
  periods: ApplausePeriods;
  counts: ApplauseCounts;
  characterId: number;
  name: string;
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
  'NOT_FOUND',
  'METHOD_NOT_ALLOWED',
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
