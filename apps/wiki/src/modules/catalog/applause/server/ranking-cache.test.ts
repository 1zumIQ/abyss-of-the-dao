/**
 * @vitest-environment node
 */

import { describe, expect, it, vi } from 'vitest';
import {
  APPLAUSE_CACHE_FRESHNESS_HEADROOM_MS,
  APPLAUSE_FULL_CHAIN_FRESH_MS,
  APPLAUSE_SCHEMA_VERSION,
  encodeApplauseRankingResponse,
  encodeApplauseWeeklyResponse,
  type ApplausePeriods,
  type ApplauseRankingResponse,
  type ApplauseWeeklySnapshot,
} from '@daoyuan/catalog/applause/protocol';
import {
  ACTIVE_APPLAUSE_CHARACTERS,
  getBeijingPeriods,
} from '@daoyuan/catalog/applause/domain';
import { PUBLISHED_VERSION_KEYS } from '@daoyuan/catalog/versioning';
import type { RedisExpiringValueStore, RedisExpiry } from '@/platform/redis/server';
import {
  createRedisRankingCache,
  getApplauseFullRankingCacheKey,
  getApplauseRankingCacheTag,
  getApplauseRankingSnapshotFreshUntilMs,
  getApplauseWeeklyRankingCacheKey,
} from './ranking-cache';

const AS_OF = '2026-07-10T12:00:00.000Z';
const AS_OF_MS = Date.parse(AS_OF);
const PERIODS = getBeijingPeriods(new Date(AS_OF_MS));

function weeklySnapshot(asOf = AS_OF): ApplauseWeeklySnapshot {
  const periods = getBeijingPeriods(new Date(asOf));
  return {
    schemaVersion: APPLAUSE_SCHEMA_VERSION,
    asOf,
    timezone: 'Asia/Shanghai',
    periods: { week: periods.week },
    characters: ACTIVE_APPLAUSE_CHARACTERS.map(({ characterId }, index) => ({
      characterId,
      week: index,
    })),
    featuredTopByVersion: Object.fromEntries(PUBLISHED_VERSION_KEYS.map((version) => [
      version,
      {
        state: 'ready' as const,
        source: 'current' as const,
        weekId: periods.week,
        characters: [{
          characterId: ACTIVE_APPLAUSE_CHARACTERS[0].characterId,
          week: 0,
        }],
      },
    ])) as ApplauseWeeklySnapshot['featuredTopByVersion'],
  };
}

function fullSnapshot(asOf = AS_OF): ApplauseRankingResponse {
  return {
    schemaVersion: APPLAUSE_SCHEMA_VERSION,
    asOf,
    timezone: 'Asia/Shanghai',
    periods: getBeijingPeriods(new Date(asOf)),
    characters: ACTIVE_APPLAUSE_CHARACTERS.map(({ characterId }, index) => ({
      characterId,
      counts: {
        day: index,
        week: index + 1,
        month: index + 2,
        year: index + 3,
        total: index + 4,
      },
    })),
  };
}

function fakeRedisCache() {
  const values = new Map<string, unknown>();
  const get = vi.fn(async (key: string): Promise<unknown | null> => (
    values.has(key) ? values.get(key) : null
  ));
  const setWithExpiry = vi.fn(async (
    key: string,
    value: unknown,
    _expiry: RedisExpiry,
  ): Promise<void> => {
    values.set(key, value);
  });
  return {
    store: { get, setWithExpiry } satisfies RedisExpiringValueStore,
    get,
    setWithExpiry,
    values,
  };
}

describe('Redis applause ranking cache', () => {
  it('uses versioned environment and registry scoped keys', async () => {
    const redis = fakeRedisCache();
    const cache = createRedisRankingCache({
      environment: 'preview',
      store: redis.store,
      now: () => AS_OF_MS,
      registryFingerprint: 'registry-fixture',
      featuredTopDatasetFingerprint: 'dataset-fixture',
      publishedVersionKeys: PUBLISHED_VERSION_KEYS,
    });
    const weekly = weeklySnapshot();
    const full = fullSnapshot();

    await cache.setWeekly(weekly);
    await cache.setFull(full);

    expect(redis.setWithExpiry).toHaveBeenNthCalledWith(
      1,
      getApplauseWeeklyRankingCacheKey(
        'preview',
        PERIODS.week,
        'registry-fixture',
        'dataset-fixture',
      ),
      encodeApplauseWeeklyResponse(weekly),
      { seconds: 11 },
    );
    expect(redis.setWithExpiry).toHaveBeenNthCalledWith(
      2,
      getApplauseFullRankingCacheKey('preview', PERIODS, 'registry-fixture'),
      encodeApplauseRankingResponse(full),
      { seconds: 11 },
    );
    expect(getApplauseRankingCacheTag('production')).not.toBe(
      getApplauseRankingCacheTag('preview'),
    );
    expect(getApplauseWeeklyRankingCacheKey(
      'preview',
      PERIODS.week,
      'registry-fixture',
      'dataset-a',
    )).not.toBe(getApplauseWeeklyRankingCacheKey(
      'preview',
      PERIODS.week,
      'registry-fixture',
      'dataset-b',
    ));
  });

  it('caps full freshness at the first period boundary and preserves weekly freshness', async () => {
    const boundaryAsOf = '2026-07-10T15:59:50.000Z';
    const boundaryAtMs = Date.parse(boundaryAsOf);
    const redis = fakeRedisCache();
    const cache = createRedisRankingCache({
      environment: 'development',
      store: redis.store,
      now: () => boundaryAtMs,
      featuredTopDatasetFingerprint: 'dataset-fixture',
      publishedVersionKeys: PUBLISHED_VERSION_KEYS,
    });
    const weekly = weeklySnapshot(boundaryAsOf);
    const full = fullSnapshot(boundaryAsOf);

    expect(getApplauseRankingSnapshotFreshUntilMs(full)).toBe(Date.parse('2026-07-10T16:00:00.000Z'));
    expect(getApplauseRankingSnapshotFreshUntilMs(weekly)).toBe(
      boundaryAtMs + APPLAUSE_FULL_CHAIN_FRESH_MS,
    );

    await cache.setFull(full);
    await cache.setWeekly(weekly);
    expect(redis.setWithExpiry.mock.calls[0][2]).toEqual({ seconds: 6 });
    expect(redis.setWithExpiry.mock.calls[1][2]).toEqual({ seconds: 11 });
  });

  it('parses typed DTOs and treats null, malformed, mismatched, and expired values as misses', async () => {
    let nowMs = AS_OF_MS;
    const redis = fakeRedisCache();
    const cache = createRedisRankingCache({
      environment: 'development',
      store: redis.store,
      now: () => nowMs,
      registryFingerprint: 'registry-fixture',
      featuredTopDatasetFingerprint: 'dataset-fixture',
      publishedVersionKeys: PUBLISHED_VERSION_KEYS,
    });
    const weeklyKey = getApplauseWeeklyRankingCacheKey(
      'development',
      PERIODS.week,
      'registry-fixture',
      'dataset-fixture',
    );
    const fullKey = getApplauseFullRankingCacheKey(
      'development',
      PERIODS,
      'registry-fixture',
    );

    await expect(cache.getWeekly(PERIODS.week)).resolves.toBeUndefined();
    expect(redis.get).toHaveReturnedWith(expect.any(Promise));

    redis.values.set(weeklyKey, { schemaVersion: 1 });
    await expect(cache.getWeekly(PERIODS.week)).resolves.toBeUndefined();

    redis.values.set(fullKey, encodeApplauseRankingResponse({
      ...fullSnapshot(),
      periods: { ...PERIODS, day: '2026-07-09' } satisfies ApplausePeriods,
    }));
    await expect(cache.getFull(PERIODS)).resolves.toBeUndefined();

    redis.values.set(weeklyKey, encodeApplauseWeeklyResponse(weeklySnapshot()));
    await expect(cache.getWeekly(PERIODS.week)).resolves.toEqual(weeklySnapshot());

    const currentWeekly = weeklySnapshot();
    redis.values.set(weeklyKey, {
      schemaVersion: 1,
      asOf: currentWeekly.asOf,
      timezone: currentWeekly.timezone,
      periods: currentWeekly.periods,
      characters: currentWeekly.characters,
      featuredTopByVersion: currentWeekly.featuredTopByVersion,
    });
    await expect(cache.getWeekly(PERIODS.week)).resolves.toEqual(weeklySnapshot());

    nowMs = AS_OF_MS + APPLAUSE_FULL_CHAIN_FRESH_MS;
    await expect(cache.getWeekly(PERIODS.week)).resolves.toBeUndefined();

    nowMs = AS_OF_MS;
    redis.values.set(
      weeklyKey,
      encodeApplauseWeeklyResponse(weeklySnapshot('2026-07-10T12:00:10.000Z')),
    );
    await expect(cache.getWeekly(PERIODS.week)).resolves.toBeUndefined();
  });

  it('treats the final delivery headroom as a cache miss', async () => {
    let nowMs = AS_OF_MS;
    const redis = fakeRedisCache();
    const cache = createRedisRankingCache({
      environment: 'development',
      store: redis.store,
      now: () => nowMs,
      registryFingerprint: 'registry-fixture',
      featuredTopDatasetFingerprint: 'dataset-fixture',
      publishedVersionKeys: PUBLISHED_VERSION_KEYS,
    });
    const weekly = weeklySnapshot();
    const full = fullSnapshot();

    await cache.setWeekly(weekly);
    await cache.setFull(full);
    nowMs += APPLAUSE_FULL_CHAIN_FRESH_MS - APPLAUSE_CACHE_FRESHNESS_HEADROOM_MS;

    await expect(cache.getWeekly(PERIODS.week)).resolves.toBeUndefined();
    await expect(cache.getFull(PERIODS)).resolves.toBeUndefined();
  });

  it('keeps Redis read and write failures best effort', async () => {
    const readFailure = createRedisRankingCache({
      environment: 'development',
      store: {
        get: async () => { throw new Error('read failed'); },
        setWithExpiry: async () => undefined,
      },
      now: () => AS_OF_MS,
      featuredTopDatasetFingerprint: 'dataset-fixture',
      publishedVersionKeys: PUBLISHED_VERSION_KEYS,
    });
    await expect(readFailure.getWeekly(PERIODS.week)).resolves.toBeUndefined();

    const writeFailure = createRedisRankingCache({
      environment: 'development',
      store: {
        get: async () => null,
        setWithExpiry: async () => { throw new Error('write failed'); },
      },
      now: () => AS_OF_MS,
      featuredTopDatasetFingerprint: 'dataset-fixture',
      publishedVersionKeys: PUBLISHED_VERSION_KEYS,
    });
    await expect(writeFailure.setFull(fullSnapshot())).resolves.toBeUndefined();
  });
});
