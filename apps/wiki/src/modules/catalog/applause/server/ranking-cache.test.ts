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
import {
  createVercelRuntimeRankingCache,
  getApplauseFullRankingCacheKey,
  getApplauseFullRankingCacheTag,
  getApplauseRankingCacheTag,
  getApplauseRankingSnapshotFreshUntilMs,
  getApplauseWeeklyRankingCacheKey,
  getApplauseWeeklyRankingCacheTag,
  type RuntimeCacheBoundary,
  type RuntimeCacheSetOptions,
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

function fakeRuntimeCache() {
  const values = new Map<string, unknown>();
  const get = vi.fn(async (key: string): Promise<unknown | null> => (
    values.has(key) ? values.get(key) : null
  ));
  const set = vi.fn(async (
    key: string,
    value: unknown,
    _options?: RuntimeCacheSetOptions,
  ): Promise<void> => {
    values.set(key, value);
  });
  return {
    boundary: { get, set } satisfies RuntimeCacheBoundary,
    get,
    set,
    values,
  };
}

describe('Vercel applause Runtime Cache adapter', () => {
  it('uses versioned environment and registry scoped keys and tags', async () => {
    const runtime = fakeRuntimeCache();
    const cache = createVercelRuntimeRankingCache({
      environment: 'preview',
      getRuntimeCache: () => runtime.boundary,
      now: () => AS_OF_MS,
      registryFingerprint: 'registry-fixture',
      featuredTopDatasetFingerprint: 'dataset-fixture',
      publishedVersionKeys: PUBLISHED_VERSION_KEYS,
    });
    const weekly = weeklySnapshot();
    const full = fullSnapshot();

    await cache.setWeekly(weekly);
    await cache.setFull(full);

    expect(runtime.set).toHaveBeenNthCalledWith(
      1,
      getApplauseWeeklyRankingCacheKey(
        'preview',
        PERIODS.week,
        'registry-fixture',
        'dataset-fixture',
      ),
      encodeApplauseWeeklyResponse(weekly),
      {
        name: 'applause-weekly-rankings',
        tags: [
          getApplauseRankingCacheTag('preview'),
          getApplauseWeeklyRankingCacheTag('preview'),
        ],
        ttl: 11,
      },
    );
    expect(runtime.set).toHaveBeenNthCalledWith(
      2,
      getApplauseFullRankingCacheKey('preview', PERIODS, 'registry-fixture'),
      encodeApplauseRankingResponse(full),
      {
        name: 'applause-full-rankings',
        tags: [
          getApplauseRankingCacheTag('preview'),
          getApplauseFullRankingCacheTag('preview'),
        ],
        ttl: 11,
      },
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
    const runtime = fakeRuntimeCache();
    const cache = createVercelRuntimeRankingCache({
      environment: 'development',
      getRuntimeCache: () => runtime.boundary,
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
    expect(runtime.set.mock.calls[0][2]).toEqual(expect.objectContaining({ ttl: 6 }));
    expect(runtime.set.mock.calls[1][2]).toEqual(expect.objectContaining({ ttl: 11 }));
  });

  it('parses typed DTOs and treats null, malformed, mismatched, and expired values as misses', async () => {
    let nowMs = AS_OF_MS;
    const runtime = fakeRuntimeCache();
    const cache = createVercelRuntimeRankingCache({
      environment: 'development',
      getRuntimeCache: () => runtime.boundary,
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
    expect(runtime.get).toHaveReturnedWith(expect.any(Promise));

    runtime.values.set(weeklyKey, { schemaVersion: 1 });
    await expect(cache.getWeekly(PERIODS.week)).resolves.toBeUndefined();

    runtime.values.set(fullKey, encodeApplauseRankingResponse({
      ...fullSnapshot(),
      periods: { ...PERIODS, day: '2026-07-09' } satisfies ApplausePeriods,
    }));
    await expect(cache.getFull(PERIODS)).resolves.toBeUndefined();

    runtime.values.set(weeklyKey, encodeApplauseWeeklyResponse(weeklySnapshot()));
    await expect(cache.getWeekly(PERIODS.week)).resolves.toEqual(weeklySnapshot());

    const currentWeekly = weeklySnapshot();
    runtime.values.set(weeklyKey, {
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
    runtime.values.set(
      weeklyKey,
      encodeApplauseWeeklyResponse(weeklySnapshot('2026-07-10T12:00:10.000Z')),
    );
    await expect(cache.getWeekly(PERIODS.week)).resolves.toBeUndefined();
  });

  it('treats the final delivery headroom as a cache miss', async () => {
    let nowMs = AS_OF_MS;
    const runtime = fakeRuntimeCache();
    const cache = createVercelRuntimeRankingCache({
      environment: 'development',
      getRuntimeCache: () => runtime.boundary,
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

  it('keeps Runtime Cache factory, read, and write failures best effort', async () => {
    const factoryFailure = createVercelRuntimeRankingCache({
      environment: 'development',
      getRuntimeCache: () => { throw new Error('runtime cache unavailable'); },
      now: () => AS_OF_MS,
      featuredTopDatasetFingerprint: 'dataset-fixture',
      publishedVersionKeys: PUBLISHED_VERSION_KEYS,
    });
    await expect(factoryFailure.getWeekly(PERIODS.week)).resolves.toBeUndefined();
    await expect(factoryFailure.setWeekly(weeklySnapshot())).resolves.toBeUndefined();

    const operationFailure = createVercelRuntimeRankingCache({
      environment: 'development',
      getRuntimeCache: () => ({
        get: async () => { throw new Error('read failed'); },
        set: async () => { throw new Error('write failed'); },
      }),
      now: () => AS_OF_MS,
      featuredTopDatasetFingerprint: 'dataset-fixture',
      publishedVersionKeys: PUBLISHED_VERSION_KEYS,
    });
    await expect(operationFailure.getFull(PERIODS)).resolves.toBeUndefined();
    await expect(operationFailure.setFull(fullSnapshot())).resolves.toBeUndefined();
  });
});
