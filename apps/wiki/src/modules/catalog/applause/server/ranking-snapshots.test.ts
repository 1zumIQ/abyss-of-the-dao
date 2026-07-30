/**
 * @vitest-environment node
 */

import { describe, expect, it, vi } from 'vitest';
import {
  APPLAUSE_CACHE_FRESHNESS_HEADROOM_MS,
  APPLAUSE_FULL_CHAIN_FRESH_MS,
  type ApplauseCounts,
  type ApplausePeriods,
} from '@daoyuan/catalog/applause/protocol';
import {
  ACTIVE_APPLAUSE_CHARACTERS,
  getBeijingPeriods,
  getPreviousBeijingWeekId,
} from '@daoyuan/catalog/applause/domain';
import { PUBLISHED_VERSION_KEYS } from '@daoyuan/catalog/versioning';
import {
  type ApplauseRankingSnapshotCache,
  createVercelRuntimeRankingCache,
  type RuntimeCacheBoundary,
  type RuntimeCacheSetOptions,
} from './ranking-cache';
import {
  type ApplauseBackgroundTaskScheduler,
  ApplauseRankingSnapshotService,
} from './ranking-snapshots';
import type { ApplauseRepository, ApplauseWeeklyRankingPair } from '../application/repository';

const AS_OF = '2026-07-10T12:00:00.000Z';
const AS_OF_MS = Date.parse(AS_OF);

const IMMEDIATE_BACKGROUND_TASKS: ApplauseBackgroundTaskScheduler = {
  schedule(task) {
    void task();
  },
};

function counts(value: number): ApplauseCounts {
  return { day: value, week: value + 1, month: value + 2, year: value + 3, total: value + 4 };
}

function currentWeeks(ids: readonly number[]): Map<number, number> {
  return new Map(ids.map((id, index) => [id, index + 10]));
}

function previousWeeks(ids: readonly number[]): Map<number, number> {
  return new Map(ids.map((id) => [id, 0]));
}

function createRepository(overrides: Partial<ApplauseRepository> = {}): ApplauseRepository {
  return {
    readWeeklyRankings: vi.fn(async (ids) => currentWeeks(ids)),
    readWeeklyRankingPair: vi.fn(async (ids) => ({
      current: currentWeeks(ids),
      previous: previousWeeks(ids),
    })),
    readRankings: vi.fn<ApplauseRepository['readRankings']>(
      async (ids) => new Map(ids.map((id, index) => [id, counts(index)])),
    ),
    readQuota: vi.fn(async () => ({
      appliedDelta: 0,
      characters: [],
      redisNowMs: AS_OF_MS,
      resetAtMs: Date.parse('2026-07-10T16:00:00.000Z'),
    })),
    apply: vi.fn(async () => ({
      kind: 'applied' as const,
      applied: [],
      quota: {
        appliedDelta: 0,
        characters: [],
        redisNowMs: AS_OF_MS,
        resetAtMs: Date.parse('2026-07-10T16:00:00.000Z'),
      },
    })),
    ...overrides,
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
    values,
  };
}

function createCache(runtime: RuntimeCacheBoundary, now: () => number) {
  return createVercelRuntimeRankingCache({
    environment: 'development',
    getRuntimeCache: () => runtime,
    now,
    registryFingerprint: 'registry-fixture',
    featuredTopDatasetFingerprint: 'dataset-fixture',
    publishedVersionKeys: PUBLISHED_VERSION_KEYS,
  });
}

function emptySnapshotCache(): ApplauseRankingSnapshotCache {
  return {
    getWeekly: async () => undefined,
    setWeekly: async () => undefined,
    getFull: async () => undefined,
    setFull: async () => undefined,
  };
}

function createSnapshotService(
  repository: ApplauseRepository,
  cache: ApplauseRankingSnapshotCache,
  backgroundTasks: ApplauseBackgroundTaskScheduler,
): ApplauseRankingSnapshotService {
  return new ApplauseRankingSnapshotService(repository, cache, backgroundTasks, {
    publishedVersionKeys: PUBLISHED_VERSION_KEYS,
    loadFeaturedTopDataset: async () => ({
      characters: ACTIVE_APPLAUSE_CHARACTERS.map(({ characterId, name }) => ({
        id: characterId,
        name,
        realmTier: '未知' as const,
      })),
    }),
  });
}

function controlledBackgroundTasks() {
  const tasks: Array<() => Promise<void>> = [];
  const schedule = vi.fn((task: () => Promise<void>) => {
    tasks.push(task);
  });
  return {
    scheduler: { schedule } satisfies ApplauseBackgroundTaskScheduler,
    schedule,
    tasks,
    async flush(): Promise<void> {
      while (tasks.length > 0) {
        await tasks.shift()?.();
      }
    },
  };
}

describe('ApplauseRankingSnapshotService', () => {
  it('reads current and previous weeks once, then returns the exact cached weekly snapshot', async () => {
    let nowMs = AS_OF_MS;
    const runtime = fakeRuntimeCache();
    const cache = createCache(runtime.boundary, () => nowMs);
    const repository = createRepository();
    const service = createSnapshotService(
      repository,
      cache,
      IMMEDIATE_BACKGROUND_TASKS,
    );

    const first = await service.readWeekly(new Date(nowMs));
    nowMs += 1_000;
    const second = await service.readWeekly(new Date(nowMs));

    expect(first.asOf).toBe(AS_OF);
    expect(second.asOf).toBe(AS_OF);
    expect(repository.readWeeklyRankingPair).toHaveBeenCalledTimes(1);
    expect(repository.readWeeklyRankingPair).toHaveBeenCalledWith(
      ACTIVE_APPLAUSE_CHARACTERS.map(({ characterId }) => characterId),
      '2026-W28',
      '2026-W27',
    );
    expect(repository.readRankings).not.toHaveBeenCalled();
    expect(first.characters).toHaveLength(ACTIVE_APPLAUSE_CHARACTERS.length);
    expect(first.featuredTopByVersion.v52).toMatchObject({
      state: 'ready', source: 'current', weekId: '2026-W28',
    });
  });

  it('keeps current-week rankings and Top N successful while the historical read is unavailable', async () => {
    const repository = createRepository({
      readWeeklyRankingPair: vi.fn(async (ids) => ({ current: currentWeeks(ids) })),
    });
    const service = createSnapshotService(
      repository,
      emptySnapshotCache(),
      IMMEDIATE_BACKGROUND_TASKS,
    );

    const weekly = await service.readWeekly(new Date(AS_OF_MS));

    expect(weekly.characters).toHaveLength(ACTIVE_APPLAUSE_CHARACTERS.length);
    expect(Object.values(weekly.featuredTopByVersion)).toEqual(
      Array.from({ length: PUBLISHED_VERSION_KEYS.length }, () => expect.objectContaining({
        state: 'ready', source: 'current', weekId: '2026-W28',
      })),
    );
  });

  it('does not let a full snapshot project away the weekly historical Top N contract', async () => {
    let nowMs = AS_OF_MS;
    const runtime = fakeRuntimeCache();
    const repository = createRepository();
    const service = createSnapshotService(
      repository,
      createCache(runtime.boundary, () => nowMs),
      IMMEDIATE_BACKGROUND_TASKS,
    );

    await service.readFull(new Date(nowMs));
    nowMs += 1_000;
    const weekly = await service.readWeekly(new Date(nowMs));

    expect(repository.readRankings).toHaveBeenCalledTimes(1);
    expect(repository.readWeeklyRankingPair).toHaveBeenCalledTimes(1);
    expect(weekly.asOf).toBe(new Date(nowMs).toISOString());
    expect(weekly.featuredTopByVersion.v49.state).toBe('ready');
  });

  it('singleflights concurrent weekly misses and ignores cache failures', async () => {
    let resolvePair!: (value: ApplauseWeeklyRankingPair) => void;
    const readWeeklyRankingPair = vi.fn(async () => new Promise<ApplauseWeeklyRankingPair>((resolve) => {
      resolvePair = resolve;
    }));
    const repository = createRepository({ readWeeklyRankingPair });
    const failingCache = {
      getWeekly: async () => { throw new Error('cache read failed'); },
      setWeekly: async () => { throw new Error('cache write failed'); },
      getFull: async (_periods: ApplausePeriods) => { throw new Error('cache read failed'); },
      setFull: async () => { throw new Error('cache write failed'); },
    };
    const service = createSnapshotService(
      repository,
      failingCache,
      IMMEDIATE_BACKGROUND_TASKS,
    );

    const first = service.readWeekly(new Date(AS_OF_MS));
    const second = service.readWeekly(new Date(AS_OF_MS));
    expect(first).toBe(second);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(readWeeklyRankingPair).toHaveBeenCalledTimes(1);

    resolvePair({
      current: currentWeeks(ACTIVE_APPLAUSE_CHARACTERS.map(({ characterId }) => characterId)),
      previous: previousWeeks(ACTIVE_APPLAUSE_CHARACTERS.map(({ characterId }) => characterId)),
    });
    await expect(Promise.all([first, second])).resolves.toEqual([
      expect.objectContaining({ asOf: AS_OF }),
      expect.objectContaining({ asOf: AS_OF }),
    ]);
  });

  it('returns before best-effort full-cache writes without writing a weekly projection', async () => {
    const backgroundTasks = controlledBackgroundTasks();
    const setFull = vi.fn(async () => {
      throw new Error('full cache write failed');
    });
    const setWeekly = vi.fn(async () => undefined);
    const cache: ApplauseRankingSnapshotCache = {
      ...emptySnapshotCache(),
      setFull,
      setWeekly,
    };
    const service = createSnapshotService(
      createRepository(),
      cache,
      backgroundTasks.scheduler,
    );

    await expect(service.readFull(new Date(AS_OF_MS))).resolves.toEqual(
      expect.objectContaining({ asOf: AS_OF }),
    );
    expect(backgroundTasks.schedule).toHaveBeenCalledTimes(1);
    expect(setFull).not.toHaveBeenCalled();
    expect(setWeekly).not.toHaveBeenCalled();

    await expect(backgroundTasks.flush()).resolves.toBeUndefined();
    expect(setFull).toHaveBeenCalledTimes(1);
    expect(setWeekly).not.toHaveBeenCalled();
  });

  it('regenerates a full snapshot instead of returning the final cache-guard second', async () => {
    let nowMs = AS_OF_MS;
    const runtime = fakeRuntimeCache();
    const cache = createCache(runtime.boundary, () => nowMs);
    const repository = createRepository();
    const backgroundTasks = controlledBackgroundTasks();
    const service = createSnapshotService(
      repository,
      cache,
      backgroundTasks.scheduler,
    );

    await service.readFull(new Date(nowMs));
    await backgroundTasks.flush();
    nowMs += APPLAUSE_FULL_CHAIN_FRESH_MS - APPLAUSE_CACHE_FRESHNESS_HEADROOM_MS;
    const refreshed = await service.readFull(new Date(nowMs));

    expect(refreshed.asOf).toBe(new Date(nowMs).toISOString());
    expect(repository.readRankings).toHaveBeenCalledTimes(2);
  });

  it('separates weekly singleflight keys across natural periods and pairs each previous week', async () => {
    const repository = createRepository();
    const service = createSnapshotService(
      repository,
      emptySnapshotCache(),
      IMMEDIATE_BACKGROUND_TASKS,
    );
    const nextWeek = new Date('2026-07-13T16:00:00.000Z');

    await service.readWeekly(new Date(AS_OF_MS));
    await service.readWeekly(nextWeek);

    expect(repository.readWeeklyRankingPair).toHaveBeenNthCalledWith(
      1,
      expect.any(Array),
      getBeijingPeriods(new Date(AS_OF_MS)).week,
      getPreviousBeijingWeekId(new Date(AS_OF_MS)),
    );
    expect(repository.readWeeklyRankingPair).toHaveBeenNthCalledWith(
      2,
      expect.any(Array),
      getBeijingPeriods(nextWeek).week,
      getPreviousBeijingWeekId(nextWeek),
    );
  });
});
