export const APPLAUSE_SCHEMA_VERSION = 3 as const;
export const APPLAUSE_MAX_WRITE_RETRY_AFTER_SECONDS = 172_800;
export {
  LIVE_STATS_FRESHNESS_MS as APPLAUSE_FULL_CHAIN_FRESH_MS,
  LIVE_STATS_HEADROOM_MS as APPLAUSE_CACHE_FRESHNESS_HEADROOM_MS,
} from '@daoyuan/cache/live-stats';
export const APPLAUSE_ORIGIN_AGE_HEADER = 'X-Applause-Origin-Age';

/** Every Applause API route: one write, and the reads that share an ingress limit. */
export const APPLAUSE_API_PATHS = {
  write: '/api/v1/characters/applause',
  quota: '/api/v1/characters/applause/quota',
  rankings: '/api/v1/characters/applause/rankings',
  weeklyRankings: '/api/v1/characters/applause/rankings/weekly',
} as const;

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
