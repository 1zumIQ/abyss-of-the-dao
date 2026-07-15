import 'server-only';

import { createHash } from 'node:crypto';
import {
  APPLAUSE_CACHE_FRESHNESS_HEADROOM_MS,
  APPLAUSE_FULL_CHAIN_FRESH_MS,
  APPLAUSE_PERIOD_KEYS,
  APPLAUSE_SCHEMA_VERSION,
  type ApplausePeriods,
  type ApplauseRankingResponse,
  type ApplauseWeeklySnapshot,
} from '../../applause/contracts';
import {
  parseApplauseRankingResponse,
  parseApplauseWeeklyResponse,
  parseCanonicalIsoTimestamp,
} from '../../applause/client-response';
import { getApplausePeriodEndMs } from '../../applause/periods';
import { ACTIVE_APPLAUSE_CHARACTERS } from '../../applause/registry';
import type { ApplauseEnvironment } from './config';
import { CATALOG_DATASET_FINGERPRINT } from '@/modules/catalog/data/server';

const APPLAUSE_FEATURED_TOP_DATASET_FINGERPRINT = CATALOG_DATASET_FINGERPRINT;

export const APPLAUSE_RANKING_CACHE_VERSION = 'v2' as const;
const CACHE_TAG_ROOT = `applause-rankings:${APPLAUSE_RANKING_CACHE_VERSION}`;

export const APPLAUSE_ACTIVE_REGISTRY_FINGERPRINT = createHash('sha256')
  .update(ACTIVE_APPLAUSE_CHARACTERS.map(({ characterId }) => characterId).join(','))
  .digest('hex');

export type RuntimeCacheSetOptions = {
  name?: string;
  tags?: string[];
  ttl?: number;
};

/** Structural subset returned by `@vercel/functions` `getCache()`. */
export interface RuntimeCacheBoundary {
  get(key: string): Promise<unknown | null | undefined>;
  set(key: string, value: unknown, options?: RuntimeCacheSetOptions): Promise<void>;
}

export interface ApplauseRankingSnapshotCache {
  getWeekly(weekId: string): Promise<ApplauseWeeklySnapshot | undefined>;
  setWeekly(snapshot: ApplauseWeeklySnapshot): Promise<void>;
  getFull(periods: ApplausePeriods): Promise<ApplauseRankingResponse | undefined>;
  setFull(snapshot: ApplauseRankingResponse): Promise<void>;
}

type RankingSnapshot = ApplauseWeeklySnapshot | ApplauseRankingResponse;

function isFullSnapshot(snapshot: RankingSnapshot): snapshot is ApplauseRankingResponse {
  return 'day' in snapshot.periods;
}

export function getApplauseRankingSnapshotFreshUntilMs(snapshot: RankingSnapshot): number | null {
  const authorityAtMs = parseCanonicalIsoTimestamp(snapshot.asOf);
  if (authorityAtMs === null) return null;

  let freshUntilMs = authorityAtMs + APPLAUSE_FULL_CHAIN_FRESH_MS;
  if (isFullSnapshot(snapshot)) {
    for (const period of APPLAUSE_PERIOD_KEYS) {
      const periodEndMs = getApplausePeriodEndMs(period, snapshot.periods[period]);
      if (periodEndMs === null) return null;
      freshUntilMs = Math.min(freshUntilMs, periodEndMs);
    }
    return freshUntilMs;
  }

  const weekEndMs = getApplausePeriodEndMs('week', snapshot.periods.week);
  return weekEndMs === null ? null : Math.min(freshUntilMs, weekEndMs);
}

function cacheKeyPrefix(
  environment: ApplauseEnvironment,
  registryFingerprint: string,
): string {
  return [
    'applause',
    'rankings',
    APPLAUSE_RANKING_CACHE_VERSION,
    `schema-${APPLAUSE_SCHEMA_VERSION}`,
    environment,
    registryFingerprint,
  ].join(':');
}

export function getApplauseRankingCacheTag(environment: ApplauseEnvironment): string {
  return `${CACHE_TAG_ROOT}:${environment}`;
}

export function getApplauseWeeklyRankingCacheTag(environment: ApplauseEnvironment): string {
  return `${getApplauseRankingCacheTag(environment)}:weekly`;
}

export function getApplauseFullRankingCacheTag(environment: ApplauseEnvironment): string {
  return `${getApplauseRankingCacheTag(environment)}:full`;
}

export function getApplauseWeeklyRankingCacheKey(
  environment: ApplauseEnvironment,
  weekId: string,
  registryFingerprint = APPLAUSE_ACTIVE_REGISTRY_FINGERPRINT,
  featuredTopDatasetFingerprint: string = APPLAUSE_FEATURED_TOP_DATASET_FINGERPRINT,
): string {
  return [
    cacheKeyPrefix(environment, registryFingerprint),
    'weekly',
    `dataset-${featuredTopDatasetFingerprint}`,
    weekId,
  ].join(':');
}

export function getApplauseFullRankingCacheKey(
  environment: ApplauseEnvironment,
  periods: ApplausePeriods,
  registryFingerprint = APPLAUSE_ACTIVE_REGISTRY_FINGERPRINT,
): string {
  return [
    cacheKeyPrefix(environment, registryFingerprint),
    'full',
    periods.day,
    periods.week,
    periods.month,
    periods.year,
  ].join(':');
}

function periodsEqual(left: ApplausePeriods, right: ApplausePeriods): boolean {
  return APPLAUSE_PERIOD_KEYS.every((period) => left[period] === right[period]);
}

export function createVercelRuntimeRankingCache(options: {
  environment: ApplauseEnvironment;
  getRuntimeCache: () => RuntimeCacheBoundary;
  now?: () => number;
  registryFingerprint?: string;
  featuredTopDatasetFingerprint?: string;
}): ApplauseRankingSnapshotCache {
  const now = options.now ?? Date.now;
  const registryFingerprint = options.registryFingerprint ?? APPLAUSE_ACTIVE_REGISTRY_FINGERPRINT;
  const featuredTopDatasetFingerprint = options.featuredTopDatasetFingerprint
    ?? APPLAUSE_FEATURED_TOP_DATASET_FINGERPRINT;
  let runtimeCache: RuntimeCacheBoundary | undefined;

  function resolveRuntimeCache(): RuntimeCacheBoundary {
    runtimeCache ??= options.getRuntimeCache();
    return runtimeCache;
  }

  function isFresh(snapshot: RankingSnapshot): boolean {
    const authorityAtMs = parseCanonicalIsoTimestamp(snapshot.asOf);
    const freshUntilMs = getApplauseRankingSnapshotFreshUntilMs(snapshot);
    const nowMs = now();
    return authorityAtMs !== null
      && authorityAtMs <= nowMs
      && freshUntilMs !== null
      // Do not surface a cache entry during the final integer-second guard.
      // Its response headers could otherwise make the client conservatively
      // reject the already-near-expired 15s authority budget.
      && freshUntilMs - nowMs > APPLAUSE_CACHE_FRESHNESS_HEADROOM_MS;
  }

  async function set(
    key: string,
    snapshot: RankingSnapshot,
    name: string,
    tags: string[],
  ): Promise<void> {
    const authorityAtMs = parseCanonicalIsoTimestamp(snapshot.asOf);
    const freshUntilMs = getApplauseRankingSnapshotFreshUntilMs(snapshot);
    const nowMs = now();
    const remainingMs = authorityAtMs === null || authorityAtMs > nowMs || freshUntilMs === null
      ? 0
      : Math.min(APPLAUSE_FULL_CHAIN_FRESH_MS, freshUntilMs - nowMs);
    const cacheableRemainingMs = remainingMs - APPLAUSE_CACHE_FRESHNESS_HEADROOM_MS;
    if (cacheableRemainingMs <= 0) return;
    try {
      await resolveRuntimeCache().set(key, snapshot, {
        name,
        tags,
        ttl: Math.ceil(cacheableRemainingMs / 1_000),
      });
    } catch {
      // Runtime Cache is a cost optimization, never an availability dependency.
    }
  }

  return {
    async getWeekly(weekId) {
      try {
        const value = await resolveRuntimeCache().get(getApplauseWeeklyRankingCacheKey(
          options.environment,
          weekId,
          registryFingerprint,
          featuredTopDatasetFingerprint,
        ));
        const snapshot = parseApplauseWeeklyResponse(value);
        return snapshot?.periods.week === weekId && isFresh(snapshot) ? snapshot : undefined;
      } catch {
        return undefined;
      }
    },

    async setWeekly(snapshot) {
      await set(
        getApplauseWeeklyRankingCacheKey(
          options.environment,
          snapshot.periods.week,
          registryFingerprint,
          featuredTopDatasetFingerprint,
        ),
        snapshot,
        'applause-weekly-rankings',
        [
          getApplauseRankingCacheTag(options.environment),
          getApplauseWeeklyRankingCacheTag(options.environment),
        ],
      );
    },

    async getFull(periods) {
      try {
        const value = await resolveRuntimeCache().get(getApplauseFullRankingCacheKey(
          options.environment,
          periods,
          registryFingerprint,
        ));
        const snapshot = parseApplauseRankingResponse(value);
        return snapshot && periodsEqual(snapshot.periods, periods) && isFresh(snapshot)
          ? snapshot
          : undefined;
      } catch {
        return undefined;
      }
    },

    async setFull(snapshot) {
      await set(
        getApplauseFullRankingCacheKey(
          options.environment,
          snapshot.periods,
          registryFingerprint,
        ),
        snapshot,
        'applause-full-rankings',
        [
          getApplauseRankingCacheTag(options.environment),
          getApplauseFullRankingCacheTag(options.environment),
        ],
      );
    },
  };
}
