/**
 * @vitest-environment node
 */

import { describe, expect, it, vi } from 'vitest';
import type { RuntimeCache } from '@daoyuan/cache/contracts';
import {
  APPLAUSE_CACHE_FRESHNESS_HEADROOM_MS,
  APPLAUSE_FULL_CHAIN_FRESH_MS,
  APPLAUSE_SCHEMA_VERSION,
  encodeApplauseRankingResponse,
  encodeApplauseWeeklyResponse,
  type ApplauseRankingResponse,
  type ApplauseWeeklySnapshot,
} from '@daoyuan/applause/protocol';
import {
  ACTIVE_APPLAUSE_CHARACTERS,
} from '@daoyuan/content/character/registry';
import {
  getBeijingPeriods,
  type ApplausePeriods,
} from '@daoyuan/applause/domain';
import {
  createApplauseRankingCache,
  getApplauseRankingSnapshotFreshUntilMs,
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
  const set = vi.fn<RuntimeCache['set']>(async (key, value) => {
    values.set(key, value);
  });
  return {
    boundary: { get: async (key) => values.get(key), set } satisfies RuntimeCache,
    set,
    values,
  };
}

describe('Applause ranking cache', () => {
  it('uses versioned environment and registry scoped keys and tags', async () => {
    const runtime = fakeRuntimeCache();
    const cache = createApplauseRankingCache({
      environment: 'preview',
      cache: runtime.boundary,
      now: () => AS_OF_MS,
      registryFingerprint: 'registry-fixture',
    });
    const weekly = weeklySnapshot();
    const full = fullSnapshot();

    await cache.setWeekly(weekly);
    await cache.setFull(full);

    expect(runtime.set).toHaveBeenCalledWith(
      'applause:rankings:v2:schema-3:preview:registry-fixture:weekly:2026-W28',
      {
        schemaVersion: 3,
        data: { asOf: AS_OF, timezone: 'Asia/Shanghai', periods: { week: '2026-W28' }, characters: weekly.characters },
      },
      {
        name: 'applause-weekly-rankings',
        tags: ['applause-rankings:v2:preview', 'applause-rankings:v2:preview:weekly'],
        ttl: 11,
      },
    );
    expect(runtime.set).toHaveBeenCalledWith(
      'applause:rankings:v2:schema-3:preview:registry-fixture:full:2026-07-10:2026-W28:2026-07:2026',
      {
        schemaVersion: 3,
        data: { asOf: AS_OF, timezone: 'Asia/Shanghai', periods: PERIODS, characters: full.characters },
      },
      {
        name: 'applause-full-rankings',
        tags: ['applause-rankings:v2:preview', 'applause-rankings:v2:preview:full'],
        ttl: 11,
      },
    );
    for (const identity of [
      { environment: 'production', registryFingerprint: 'registry-fixture' },
      { environment: 'preview', registryFingerprint: 'registry-a' },
    ] as const) {
      const other = createApplauseRankingCache({
        ...identity,
        cache: runtime.boundary,
        now: () => AS_OF_MS,
      });
      await expect(other.getWeekly(PERIODS.week)).resolves.toBeUndefined();
      await expect(other.getFull(PERIODS)).resolves.toBeUndefined();
    }
  });

  it('caps full freshness at the first period boundary and preserves weekly freshness', async () => {
    const boundaryAsOf = '2026-07-10T15:59:50.000Z';
    const boundaryAtMs = Date.parse(boundaryAsOf);
    const runtime = fakeRuntimeCache();
    const cache = createApplauseRankingCache({
      environment: 'development',
      cache: runtime.boundary,
      now: () => boundaryAtMs,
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
    const cache = createApplauseRankingCache({
      environment: 'development',
      cache: runtime.boundary,
      now: () => nowMs,
      registryFingerprint: 'registry-fixture',
    });
    const prefix = 'applause:rankings:v2:schema-3:development:registry-fixture';
    const weeklyKey = `${prefix}:weekly:2026-W28`;
    const fullKey = `${prefix}:full:2026-07-10:2026-W28:2026-07:2026`;

    await expect(cache.getWeekly(PERIODS.week)).resolves.toBeUndefined();

    runtime.values.set(weeklyKey, null);
    await expect(cache.getWeekly(PERIODS.week)).resolves.toBeUndefined();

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
      featuredTopByVersion: { v52: { state: 'ready', source: 'current' } },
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
    const cache = createApplauseRankingCache({
      environment: 'development',
      cache: runtime.boundary,
      now: () => nowMs,
      registryFingerprint: 'registry-fixture',
    });
    const weekly = weeklySnapshot();
    const full = fullSnapshot();

    await cache.setWeekly(weekly);
    await cache.setFull(full);
    nowMs += APPLAUSE_FULL_CHAIN_FRESH_MS - APPLAUSE_CACHE_FRESHNESS_HEADROOM_MS;

    await expect(cache.getWeekly(PERIODS.week)).resolves.toBeUndefined();
    await expect(cache.getFull(PERIODS)).resolves.toBeUndefined();
  });

  it.each(['weekly', 'full'] as const)('keeps %s cache read/write failures best effort', async (kind) => {
    const cache = createApplauseRankingCache({
      environment: 'development',
      cache: {
        get: async () => { throw new Error('read failed'); },
        set: async () => { throw new Error('write failed'); },
      },
      now: () => AS_OF_MS,
    });
    if (kind === 'weekly') {
      await expect(cache.getWeekly(PERIODS.week)).resolves.toBeUndefined();
      await expect(cache.setWeekly(weeklySnapshot())).resolves.toBeUndefined();
    } else {
      await expect(cache.getFull(PERIODS)).resolves.toBeUndefined();
      await expect(cache.setFull(fullSnapshot())).resolves.toBeUndefined();
    }
  });
});
