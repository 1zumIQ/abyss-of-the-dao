import 'server-only';

import { createHash } from 'node:crypto';
import * as Effect from 'effect/Effect';
import type { RuntimeCache } from '@daoyuan/cache/contracts';
import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';
import {
  decodeApplauseWeeklySnapshot,
  parseApplauseRankingResponse,
  parseApplauseWeeklyResponse,
  parseCanonicalIsoTimestamp,
  APPLAUSE_CACHE_FRESHNESS_HEADROOM_MS,
  APPLAUSE_FULL_CHAIN_FRESH_MS,
  APPLAUSE_SCHEMA_VERSION,
  encodeApplauseRankingResponse,
  encodeApplauseWeeklyResponse,
  type ApplauseRankingResponse,
  type ApplauseWeeklySnapshot,
} from '@daoyuan/applause/protocol';
import {
  APPLAUSE_PERIOD_KEYS,
  getApplausePeriodEndMs,
  type ApplausePeriods,
} from '@daoyuan/applause/domain';
import { ACTIVE_APPLAUSE_CHARACTERS } from '@daoyuan/content/character/registry';
import type { ApplauseEnvironment } from '@daoyuan/applause/application';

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

/** Live snapshots can be shared only for whole seconds left after delivery headroom. */
export function getApplauseRankingSharedMaxAgeSeconds(freshUntilMs: number, nowMs: number): number {
  const remainingMs = Math.min(freshUntilMs - nowMs, APPLAUSE_FULL_CHAIN_FRESH_MS);
  return Math.max(0, Math.floor((remainingMs - APPLAUSE_CACHE_FRESHNESS_HEADROOM_MS) / 1_000));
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

  function cacheTtlSeconds(snapshot: RankingSnapshot, closed = false): number {
    const asOf = parseCanonicalIsoTimestamp(snapshot.asOf);
    const nowMs = now();
    if (asOf === null || asOf > nowMs) return 0;
    if (closed) {
      // Closed-week boards can reuse counts throughout the correction window.
      const end = getApplausePeriodEndMs('week', snapshot.periods.week);
      if (end === null || asOf < end) return 0;
      const remainingMs = asOf + APPLAUSE_FULL_CHAIN_FRESH_MS - APPLAUSE_CACHE_FRESHNESS_HEADROOM_MS - nowMs;
      return Math.max(0, Math.ceil(remainingMs / 1_000));
    }
    const freshUntilMs = getApplauseRankingSnapshotFreshUntilMs(snapshot);
    return freshUntilMs === null ? 0 : getApplauseRankingSharedMaxAgeSeconds(freshUntilMs, nowMs);
  }

  function set(
    key: string,
    snapshot: RankingSnapshot,
    name: string,
    tags: string[],
    closed = false,
  ): Promise<void> {
    return runPromise(Effect.suspend(() => {
      const ttl = cacheTtlSeconds(snapshot, closed);
      if (ttl < 1) return Effect.void;
      const encoded = isFullSnapshot(snapshot)
        ? encodeApplauseRankingResponse(snapshot)
        : encodeApplauseWeeklyResponse(snapshot);
      return portStep(() => options.cache.set(key, encoded, {
        name,
        tags,
        ttl,
      })).pipe(
        // The cache's contract is best effort: a refused or unavailable Runtime Cache put (no
        // Workers cache outside a request) only costs the next miss one Redis read.
        Effect.ignore,
      );
    }));
  }

  /** A cache miss, an unreadable entry and an unavailable cache all read as no snapshot. */
  function get<T>(key: string, accept: (value: unknown) => T | undefined): Promise<T | undefined> {
    return runPromise(portStep(() => options.cache.get(key)).pipe(
      Effect.flatMap((value) => Effect.try(() => accept(value))),
      // Runtime Cache is a cost optimization: any failure here is a miss that reads Redis.
      Effect.orElseSucceed(() => undefined),
    ));
  }

  return {
    getWeekly(weekId, closed = false) {
      return get(weeklyKey(weekId), (value) => {
        const snapshot = closed ? decodeApplauseWeeklySnapshot(value) : parseApplauseWeeklyResponse(value);
        return snapshot?.periods.week === weekId && cacheTtlSeconds(snapshot, closed) >= 1 ? snapshot : undefined;
      });
    },

    setWeekly(snapshot) {
      const end = getApplausePeriodEndMs('week', snapshot.periods.week);
      const asOf = parseCanonicalIsoTimestamp(snapshot.asOf);
      return set(
        weeklyKey(snapshot.periods.week),
        snapshot,
        'applause-weekly-rankings',
        [cacheTag, `${cacheTag}:weekly`],
        end !== null && asOf !== null && asOf >= end,
      );
    },

    getFull(periods) {
      return get(fullKey(periods), (value) => {
        const snapshot = parseApplauseRankingResponse(value);
        return snapshot && periodsEqual(snapshot.periods, periods) && cacheTtlSeconds(snapshot) >= 1
          ? snapshot
          : undefined;
      });
    },

    setFull(snapshot) {
      return set(
        fullKey(snapshot.periods),
        snapshot,
        'applause-full-rankings',
        [cacheTag, `${cacheTag}:full`],
      );
    },
  };
}
