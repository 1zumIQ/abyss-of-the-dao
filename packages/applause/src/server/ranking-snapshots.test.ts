/**
 * @vitest-environment node
 */

import { describe, expect, it, vi } from 'vitest';
import {
  APPLAUSE_CACHE_FRESHNESS_HEADROOM_MS,
  APPLAUSE_FULL_CHAIN_FRESH_MS,
  type ApplauseCounts,
  type ApplausePeriods,
} from '@daoyuan/applause/protocol';
import {
  ACTIVE_APPLAUSE_CHARACTERS,
} from '@daoyuan/content/character/registry';
import {
  getBeijingPeriods,
} from '@daoyuan/applause/domain';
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
import type { ApplauseRepository } from '@daoyuan/applause/application';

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

function createRepository(overrides: Partial<ApplauseRepository> = {}): ApplauseRepository {
  return {
    readWeeklyRankings: vi.fn(async (ids) => currentWeeks(ids)),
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
  return new ApplauseRankingSnapshotService(repository, cache, backgroundTasks);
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
  it('reads the current week once, then returns the exact cached weekly snapshot', async () => {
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
    expect(repository.readWeeklyRankings).toHaveBeenCalledTimes(1);
    expect(repository.readWeeklyRankings).toHaveBeenCalledWith(
      ACTIVE_APPLAUSE_CHARACTERS.map(({ characterId }) => characterId),
      '2026-W28',
    );
    expect(repository.readRankings).not.toHaveBeenCalled();
    expect(first.characters).toHaveLength(ACTIVE_APPLAUSE_CHARACTERS.length);
    expect(first).not.toHaveProperty('featuredTopByVersion');
  });

  it('rejects an incomplete weekly read and permits a fresh read after failure', async () => {
    let complete = false;
    const repository = createRepository({
      readWeeklyRankings: async (ids) => complete ? currentWeeks(ids) : new Map(),
    });
    const service = createSnapshotService(
      repository,
      emptySnapshotCache(),
      IMMEDIATE_BACKGROUND_TASKS,
    );

    await expect(service.readWeekly(new Date(AS_OF_MS)))
      .rejects.toThrow('Incomplete applause rankings snapshot');

    complete = true;
    const weekly = await service.readWeekly(new Date(AS_OF_MS));
    expect(weekly.characters).toHaveLength(ACTIVE_APPLAUSE_CHARACTERS.length);
    expect(weekly.characters[0]).toEqual({
      characterId: ACTIVE_APPLAUSE_CHARACTERS[0].characterId,
      week: 10,
    });
  });

  it('keeps the weekly snapshot independent from the full ranking projection', async () => {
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
    expect(repository.readWeeklyRankings).toHaveBeenCalledTimes(1);
    expect(weekly.asOf).toBe(new Date(nowMs).toISOString());
    expect(weekly.periods).toEqual({ week: getBeijingPeriods(new Date(nowMs)).week });
  });

  it('singleflights concurrent weekly misses and ignores cache failures', async () => {
    let resolveWeeks!: (value: Map<number, number>) => void;
    const readWeeklyRankings = vi.fn(async () => new Promise<Map<number, number>>((resolve) => {
      resolveWeeks = resolve;
    }));
    const repository = createRepository({ readWeeklyRankings });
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
    expect(readWeeklyRankings).toHaveBeenCalledTimes(1);

    resolveWeeks(currentWeeks(ACTIVE_APPLAUSE_CHARACTERS.map(({ characterId }) => characterId)));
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

  it('keeps current-week snapshots separate across natural periods', async () => {
    const repository = createRepository({
      readWeeklyRankings: async (ids, weekId) => new Map(ids.map((id) => [
        id,
        weekId === '2026-W28' ? 12 : 1,
      ])),
    });
    const service = createSnapshotService(
      repository,
      emptySnapshotCache(),
      IMMEDIATE_BACKGROUND_TASKS,
    );
    const nextWeek = new Date('2026-07-13T16:00:00.000Z');

    const [current, next] = await Promise.all([
      service.readWeekly(new Date(AS_OF_MS)),
      service.readWeekly(nextWeek),
    ]);

    expect(current.periods.week).toBe('2026-W28');
    expect(next.periods.week).toBe('2026-W29');
    expect(current.characters[0].week).toBe(12);
    expect(next.characters[0].week).toBe(1);
  });
});
