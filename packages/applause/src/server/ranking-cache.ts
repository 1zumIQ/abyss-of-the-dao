import 'server-only';

import { createHash } from 'node:crypto';
import type { RuntimeCache } from '@daoyuan/cache/contracts';
import {
  decodeApplauseWeeklySnapshot,
  parseApplauseRankingResponse,
  parseApplauseWeeklyResponse,
  parseCanonicalIsoTimestamp,
  APPLAUSE_CACHE_FRESHNESS_HEADROOM_MS,
  APPLAUSE_FULL_CHAIN_FRESH_MS,
  APPLAUSE_PERIOD_KEYS,
  APPLAUSE_SCHEMA_VERSION,
  encodeApplauseRankingResponse,
  encodeApplauseWeeklyResponse,
  type ApplausePeriods,
  type ApplauseRankingResponse,
  type ApplauseWeeklySnapshot,
} from '@daoyuan/applause/protocol';
import { getApplausePeriodEndMs } from '@daoyuan/applause/domain';
import { ACTIVE_APPLAUSE_CHARACTERS } from '@daoyuan/content/character/registry';
import type { ApplauseEnvironment } from '@daoyuan/applause/application';

export type { ApplauseEnvironment } from '@daoyuan/applause/application';

const APPLAUSE_RANKING_CACHE_VERSION = 'v2' as const;
const CACHE_TAG_ROOT = `applause-rankings:${APPLAUSE_RANKING_CACHE_VERSION}`;

const APPLAUSE_ACTIVE_REGISTRY_FINGERPRINT = createHash('sha256')
  .update(ACTIVE_APPLAUSE_CHARACTERS.map(({ characterId }) => characterId).join(','))
  .digest('hex');

export interface ApplauseRankingSnapshotCache {
  getWeekly(weekId: string, closed?: boolean): Promise<ApplauseWeeklySnapshot | undefined>;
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

export function getApplauseRankingCacheTag(environment: ApplauseEnvironment): string {
  return `${CACHE_TAG_ROOT}:${environment}`;
}

function periodsEqual(left: ApplausePeriods, right: ApplausePeriods): boolean {
  return APPLAUSE_PERIOD_KEYS.every((period) => left[period] === right[period]);
}

export function createApplauseRankingCache(options: {
  environment: ApplauseEnvironment;
  cache: RuntimeCache;
  now?: () => number;
  registryFingerprint?: string;
}): ApplauseRankingSnapshotCache {
  const now = options.now ?? Date.now;
  const registryFingerprint = options.registryFingerprint ?? APPLAUSE_ACTIVE_REGISTRY_FINGERPRINT;
  const keyPrefix = [
    'applause', 'rankings', APPLAUSE_RANKING_CACHE_VERSION,
    `schema-${APPLAUSE_SCHEMA_VERSION}`, options.environment, registryFingerprint,
  ].join(':');
  const cacheTag = getApplauseRankingCacheTag(options.environment);

  function weeklyKey(weekId: string): string {
    return `${keyPrefix}:weekly:${weekId}`;
  }

  function fullKey(periods: ApplausePeriods): string {
    return [keyPrefix, 'full', periods.day, periods.week, periods.month, periods.year].join(':');
  }

  function freshUntil(snapshot: RankingSnapshot, closed: boolean): number | null {
    if (!closed) return getApplauseRankingSnapshotFreshUntilMs(snapshot);
    const asOf = parseCanonicalIsoTimestamp(snapshot.asOf);
    const end = getApplausePeriodEndMs('week', snapshot.periods.week);
    return asOf !== null && end !== null && asOf >= end ? asOf + APPLAUSE_FULL_CHAIN_FRESH_MS : null;
  }

  function isFresh(snapshot: RankingSnapshot, closed = false): boolean {
    const authorityAtMs = parseCanonicalIsoTimestamp(snapshot.asOf);
    const freshUntilMs = freshUntil(snapshot, closed);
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
    closed = false,
  ): Promise<void> {
    const authorityAtMs = parseCanonicalIsoTimestamp(snapshot.asOf);
    const freshUntilMs = freshUntil(snapshot, closed);
    const nowMs = now();
    const remainingMs = authorityAtMs === null || authorityAtMs > nowMs || freshUntilMs === null
      ? 0
      : freshUntilMs - nowMs;
    const cacheableRemainingMs = remainingMs - APPLAUSE_CACHE_FRESHNESS_HEADROOM_MS;
    if (cacheableRemainingMs <= 0) return;
    try {
      const encoded = isFullSnapshot(snapshot)
        ? encodeApplauseRankingResponse(snapshot)
        : encodeApplauseWeeklyResponse(snapshot);
      await options.cache.set(key, encoded, {
        name,
        tags,
        ttl: Math.ceil(cacheableRemainingMs / 1_000),
      });
    } catch {
      // Runtime Cache is a cost optimization, never an availability dependency.
    }
  }

  return {
    async getWeekly(weekId, closed = false) {
      try {
        const value = await options.cache.get(weeklyKey(weekId));
        const snapshot = closed ? decodeApplauseWeeklySnapshot(value) : parseApplauseWeeklyResponse(value);
        return snapshot?.periods.week === weekId && isFresh(snapshot, closed) ? snapshot : undefined;
      } catch {
        return undefined;
      }
    },

    async setWeekly(snapshot) {
      const end = getApplausePeriodEndMs('week', snapshot.periods.week);
      const asOf = parseCanonicalIsoTimestamp(snapshot.asOf);
      await set(
        weeklyKey(snapshot.periods.week),
        snapshot,
        'applause-weekly-rankings',
        [cacheTag, `${cacheTag}:weekly`],
        end !== null && asOf !== null && asOf >= end,
      );
    },

    async getFull(periods) {
      try {
        const value = await options.cache.get(fullKey(periods));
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
        fullKey(snapshot.periods),
        snapshot,
        'applause-full-rankings',
        [cacheTag, `${cacheTag}:full`],
      );
    },
  };
}
