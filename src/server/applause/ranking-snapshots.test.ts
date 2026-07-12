/**
 * @jest-environment node
 */

import {
  APPLAUSE_CACHE_FRESHNESS_HEADROOM_MS,
  APPLAUSE_FULL_CHAIN_FRESH_MS,
  type ApplauseCounts,
  type ApplausePeriods,
} from '../../applause/contracts';
import { getBeijingPeriods } from '../../applause/periods';
import { ACTIVE_APPLAUSE_CHARACTERS } from '../../applause/registry';
import {
  type ApplauseRankingSnapshotCache,
  createVercelRuntimeRankingCache,
  type RuntimeCacheBoundary,
  type RuntimeCacheSetOptions,
} from './ranking-cache';
import {
  type ApplauseBackgroundTaskScheduler,
  ApplauseRankingSnapshotService,
  projectApplauseWeeklySnapshot,
} from './ranking-snapshots';
import type { ApplauseRepository } from './store';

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

function createRepository(overrides: Partial<ApplauseRepository> = {}): ApplauseRepository {
  return {
    readWeeklyRankings: jest.fn(async (ids) => new Map(ids.map((id, index) => [id, index + 10]))),
    readRankings: jest.fn(async (ids) => new Map(ids.map((id, index) => [id, counts(index)]))),
    readQuota: jest.fn(async () => ({
      appliedDelta: 0,
      redisNowMs: AS_OF_MS,
      resetAtMs: Date.parse('2026-07-10T16:00:00.000Z'),
    })),
    apply: jest.fn(async () => ({
      kind: 'applied' as const,
      applied: [],
      quota: {
        appliedDelta: 0,
        redisNowMs: AS_OF_MS,
        resetAtMs: Date.parse('2026-07-10T16:00:00.000Z'),
      },
    })),
    ...overrides,
  };
}

function fakeRuntimeCache() {
  const values = new Map<string, unknown>();
  const get = jest.fn(async (key: string): Promise<unknown | null> => (
    values.has(key) ? values.get(key) : null
  ));
  const set = jest.fn(async (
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

function controlledBackgroundTasks() {
  const tasks: Array<() => Promise<void>> = [];
  const schedule = jest.fn((task: () => Promise<void>) => {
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
  it('keeps a cold weekly read lightweight and then reuses its exact cached asOf', async () => {
    let nowMs = AS_OF_MS;
    const runtime = fakeRuntimeCache();
    const cache = createCache(runtime.boundary, () => nowMs);
    const repository = createRepository();
    const service = new ApplauseRankingSnapshotService(
      repository,
      cache,
      IMMEDIATE_BACKGROUND_TASKS,
    );

    const first = await service.readWeekly(new Date(nowMs));
    nowMs += 1_000;
    const second = await service.readWeekly(new Date(nowMs));

    expect(first.asOf).toBe(AS_OF);
    expect(second.asOf).toBe(AS_OF);
    expect(repository.readWeeklyRankings).toHaveBeenCalledTimes(1);
    expect(repository.readRankings).not.toHaveBeenCalled();
    expect(first.characters).toHaveLength(ACTIVE_APPLAUSE_CHARACTERS.length);
  });

  it('regenerates a full snapshot instead of returning the final cache-guard second', async () => {
    let nowMs = AS_OF_MS;
    const runtime = fakeRuntimeCache();
    const cache = createCache(runtime.boundary, () => nowMs);
    const repository = createRepository();
    const backgroundTasks = controlledBackgroundTasks();
    const service = new ApplauseRankingSnapshotService(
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

  it('backfills weekly from a full Redis snapshot with the same authority time', async () => {
    let nowMs = AS_OF_MS;
    const runtime = fakeRuntimeCache();
    const cache = createCache(runtime.boundary, () => nowMs);
    const repository = createRepository();
    const service = new ApplauseRankingSnapshotService(
      repository,
      cache,
      IMMEDIATE_BACKGROUND_TASKS,
    );

    const full = await service.readFull(new Date(nowMs));
    nowMs += 1_000;
    const weekly = await service.readWeekly(new Date(nowMs));

    expect(weekly).toEqual(projectApplauseWeeklySnapshot(full));
    expect(weekly.asOf).toBe(full.asOf);
    expect(repository.readRankings).toHaveBeenCalledTimes(1);
    expect(repository.readWeeklyRankings).not.toHaveBeenCalled();
  });

  it('projects an existing full cache entry on a weekly miss without reading Redis', async () => {
    let nowMs = AS_OF_MS;
    const runtime = fakeRuntimeCache();
    const cache = createCache(runtime.boundary, () => nowMs);
    const seedRepository = createRepository();
    const full = await new ApplauseRankingSnapshotService(
      seedRepository,
      cache,
      IMMEDIATE_BACKGROUND_TASKS,
    )
      .readFull(new Date(nowMs));

    // Simulate independent eviction of only the weekly projection.
    for (const key of runtime.values.keys()) {
      if (key.includes(':weekly:')) runtime.values.delete(key);
    }
    const repository = createRepository();
    const service = new ApplauseRankingSnapshotService(
      repository,
      cache,
      IMMEDIATE_BACKGROUND_TASKS,
    );
    nowMs += 10_000;
    const weekly = await service.readWeekly(new Date(nowMs));

    expect(weekly).toEqual(projectApplauseWeeklySnapshot(full));
    expect(weekly.asOf).toBe(AS_OF);
    expect(repository.readWeeklyRankings).not.toHaveBeenCalled();
    expect(repository.readRankings).not.toHaveBeenCalled();
  });

  it('singleflights concurrent weekly misses and ignores cache failures', async () => {
    let resolveWeeks!: (value: Map<number, number>) => void;
    const readWeeklyRankings = jest.fn(async () => new Promise<Map<number, number>>((resolve) => {
      resolveWeeks = resolve;
    }));
    const repository = createRepository({ readWeeklyRankings });
    const failingCache = {
      getWeekly: async () => { throw new Error('cache read failed'); },
      setWeekly: async () => { throw new Error('cache write failed'); },
      getFull: async (_periods: ApplausePeriods) => { throw new Error('cache read failed'); },
      setFull: async () => { throw new Error('cache write failed'); },
    };
    const service = new ApplauseRankingSnapshotService(
      repository,
      failingCache,
      IMMEDIATE_BACKGROUND_TASKS,
    );

    const first = service.readWeekly(new Date(AS_OF_MS));
    const second = service.readWeekly(new Date(AS_OF_MS));
    expect(first).toBe(second);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(readWeeklyRankings).toHaveBeenCalledTimes(1);

    resolveWeeks(new Map(ACTIVE_APPLAUSE_CHARACTERS.map(({ characterId }, index) => [
      characterId,
      index,
    ])));
    await expect(Promise.all([first, second])).resolves.toEqual([
      expect.objectContaining({ asOf: AS_OF }),
      expect.objectContaining({ asOf: AS_OF }),
    ]);
  });

  it.each(['weekly-first', 'full-first'] as const)(
    'reuses a visible full flight for a simultaneous %s cold miss',
    async (order) => {
      let resolveRankings!: (value: Map<number, ApplauseCounts>) => void;
      const readRankings = jest.fn(async () => new Promise<Map<number, ApplauseCounts>>((resolve) => {
        resolveRankings = resolve;
      }));
      const repository = createRepository({ readRankings });
      const service = new ApplauseRankingSnapshotService(
        repository,
        emptySnapshotCache(),
        IMMEDIATE_BACKGROUND_TASKS,
      );
      const asOf = new Date(AS_OF_MS);

      const combined = order === 'weekly-first'
        ? Promise.all([service.readWeekly(asOf), service.readFull(asOf)])
          .then(([weekly, full]) => ({ weekly, full }))
        : Promise.all([service.readFull(asOf), service.readWeekly(asOf)])
          .then(([full, weekly]) => ({ weekly, full }));

      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(readRankings).toHaveBeenCalledTimes(1);
      expect(repository.readWeeklyRankings).not.toHaveBeenCalled();

      resolveRankings(new Map(ACTIVE_APPLAUSE_CHARACTERS.map(({ characterId }, index) => [
        characterId,
        counts(index),
      ])));
      const { weekly, full } = await combined;

      expect(weekly).toEqual(projectApplauseWeeklySnapshot(full));
      expect(repository.readRankings).toHaveBeenCalledTimes(1);
      expect(repository.readWeeklyRankings).not.toHaveBeenCalled();
    },
  );

  it('returns before best-effort cache writes and isolates each background failure', async () => {
    const backgroundTasks = controlledBackgroundTasks();
    const setFull = jest.fn(async () => {
      throw new Error('full cache write failed');
    });
    const setWeekly = jest.fn(async () => undefined);
    const cache: ApplauseRankingSnapshotCache = {
      ...emptySnapshotCache(),
      setFull,
      setWeekly,
    };
    const service = new ApplauseRankingSnapshotService(
      createRepository(),
      cache,
      backgroundTasks.scheduler,
    );

    await expect(service.readFull(new Date(AS_OF_MS))).resolves.toEqual(
      expect.objectContaining({ asOf: AS_OF }),
    );
    expect(backgroundTasks.schedule).toHaveBeenCalledTimes(1);
    expect(backgroundTasks.tasks).toHaveLength(1);
    expect(setFull).not.toHaveBeenCalled();
    expect(setWeekly).not.toHaveBeenCalled();

    await expect(backgroundTasks.flush()).resolves.toBeUndefined();
    expect(setFull).toHaveBeenCalledTimes(1);
    expect(setWeekly).toHaveBeenCalledTimes(1);
  });

  it('separates singleflight keys across natural periods', async () => {
    const repository = createRepository();
    const service = new ApplauseRankingSnapshotService(
      repository,
      emptySnapshotCache(),
      IMMEDIATE_BACKGROUND_TASKS,
    );
    const nextWeek = new Date('2026-07-13T00:00:00.000Z');

    await service.readWeekly(new Date(AS_OF_MS));
    await service.readWeekly(nextWeek);

    expect(repository.readWeeklyRankings).toHaveBeenNthCalledWith(
      1,
      expect.any(Array),
      getBeijingPeriods(new Date(AS_OF_MS)).week,
    );
    expect(repository.readWeeklyRankings).toHaveBeenNthCalledWith(
      2,
      expect.any(Array),
      getBeijingPeriods(nextWeek).week,
    );
  });
});
