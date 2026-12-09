/**
 * @vitest-environment node
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { APPLAUSE_FULL_CHAIN_FRESH_MS } from '@daoyuan/applause/protocol';
import { createApplauseHandlers } from '@daoyuan/applause/server/http';
import {
  ACTIVE_APPLAUSE_CHARACTERS,
} from '@daoyuan/content/character/registry';
import {
  getBeijingPeriods,
  type ApplauseCounts,
  type ApplausePeriods,
} from '@daoyuan/applause/domain';
import {
  type ApplauseRankingSnapshotCache,
  createApplauseRankingCache,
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

type RankingRepository = Pick<ApplauseRepository, 'readPeriodRankings' | 'readRankings'>;

function createRepository(overrides: Partial<RankingRepository> = {}): RankingRepository {
  return {
    readPeriodRankings: vi.fn(async (ids) => currentWeeks(ids)),
    readRankings: vi.fn<ApplauseRepository['readRankings']>(
      async (ids) => new Map(ids.map((id, index) => [id, counts(index)])),
    ),
    ...overrides,
  };
}

function createCache(now: () => number) {
  const values = new Map<string, unknown>();
  return createApplauseRankingCache({
    environment: 'development',
    cache: {
      get: async (key) => values.get(key),
      set: async (key, value) => { values.set(key, value); },
    },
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


// Each warning test spies on console.warn; restore it so later tests see real output.
afterEach(() => { vi.restoreAllMocks(); });
describe('ApplauseRankingSnapshotService', () => {
  it('reads the current week once, then returns the exact cached weekly snapshot', async () => {
    let nowMs = AS_OF_MS;
    const cache = createCache(() => nowMs);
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
    expect(repository.readPeriodRankings).toHaveBeenCalledTimes(1);
    expect(repository.readPeriodRankings).toHaveBeenCalledWith(
      ACTIVE_APPLAUSE_CHARACTERS.map(({ characterId }) => characterId),
      'week',
      '2026-W28',
    );
    expect(repository.readRankings).not.toHaveBeenCalled();
    expect(first.characters).toHaveLength(ACTIVE_APPLAUSE_CHARACTERS.length);
    expect(first).not.toHaveProperty('featuredTopByVersion');
  });

  it('rejects an incomplete weekly read and permits a fresh read after failure', async () => {
    let complete = false;
    const repository = createRepository({
      readPeriodRankings: async (ids) => complete ? currentWeeks(ids) : new Map(),
    });
    const service = new ApplauseRankingSnapshotService(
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
    const repository = createRepository();
    const service = new ApplauseRankingSnapshotService(
      repository,
      createCache(() => nowMs),
      IMMEDIATE_BACKGROUND_TASKS,
    );

    await service.readFull(new Date(nowMs));
    nowMs += 1_000;
    const weekly = await service.readWeekly(new Date(nowMs));

    expect(repository.readRankings).toHaveBeenCalledTimes(1);
    expect(repository.readPeriodRankings).toHaveBeenCalledTimes(1);
    expect(weekly.asOf).toBe(new Date(nowMs).toISOString());
    expect(weekly.periods).toEqual({ week: getBeijingPeriods(new Date(nowMs)).week });
  });

  it.each([
    ['weekly', (service: ApplauseRankingSnapshotService) => service.readWeekly(new Date(AS_OF_MS))],
    ['full', (service: ApplauseRankingSnapshotService) => service.readFull(new Date(AS_OF_MS))],
  ])('completes a %s read while an earlier caller\'s read never settles', async (_kind, read) => {
    // The earlier caller's request ended, so its Redis call never returns.
    const stranded = new Promise<never>(() => {});
    const readPeriodRankings = vi.fn<ApplauseRepository['readPeriodRankings']>()
      .mockReturnValueOnce(stranded)
      .mockImplementation(async (ids) => currentWeeks(ids));
    const readRankings = vi.fn<ApplauseRepository['readRankings']>()
      .mockReturnValueOnce(stranded)
      .mockImplementation(async (ids) => new Map(ids.map((id, index) => [id, counts(index)])));
    const service = new ApplauseRankingSnapshotService(
      createRepository({ readPeriodRankings, readRankings }),
      emptySnapshotCache(),
      IMMEDIATE_BACKGROUND_TASKS,
    );

    void read(service);
    await expect(read(service)).resolves.toMatchObject({ asOf: AS_OF });
  });

  it('reads Redis when the Runtime Cache fails, warning about each cache failure', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const repository = createRepository();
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

    await expect(service.readWeekly(new Date(AS_OF_MS))).resolves.toMatchObject({ asOf: AS_OF });
    expect(repository.readPeriodRankings).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls.map(([message]) => String(message))).toEqual([
      expect.stringContaining('read-weekly'),
      expect.stringContaining('write'),
    ]);
  });

  it('returns before best-effort full-cache writes without writing a weekly projection', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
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
    const service = new ApplauseRankingSnapshotService(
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
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('write'), expect.objectContaining({ message: 'full cache write failed' }));
  });

  it('returns a successful snapshot when background scheduling is unavailable', async () => {
    const service = new ApplauseRankingSnapshotService(
      createRepository(),
      emptySnapshotCache(),
      { schedule: () => { throw new Error('no request context'); } },
    );

    await expect(service.readWeekly(new Date(AS_OF_MS))).resolves.toMatchObject({ asOf: AS_OF });
    await expect(service.readFull(new Date(AS_OF_MS))).resolves.toMatchObject({ asOf: AS_OF });
  });

  it.each([
    {
      scenario: 'serves a cached week with one whole shareable second left',
      responseAt: '2026-07-10T12:00:10.000Z', cached: true, cacheControl: 'public, s-maxage=1',
    },
    {
      scenario: 'refreshes a cached week with half a shareable second left',
      responseAt: '2026-07-10T12:00:10.500Z', cached: false, cacheControl: 'public, s-maxage=11',
    },
    {
      scenario: 'returns no-store for a fresh weekly snapshot just before rollover',
      responseAt: '2026-07-12T15:59:55.500Z', cached: false, cacheControl: 'no-store',
    },
  ])('$scenario', async ({ responseAt, cached, cacheControl }) => {
    let nowMs = AS_OF_MS;
    const repository = createRepository();
    const service = new ApplauseRankingSnapshotService(
      repository, createCache(() => nowMs), IMMEDIATE_BACKGROUND_TASKS,
    );
    await service.readWeekly(new Date(nowMs));
    nowMs = Date.parse(responseAt);
    const handlers = createApplauseHandlers({
      now: () => new Date(nowMs),
      getRankingServices: () => ({ config: { environment: 'development' }, rankingSnapshots: service }),
      cdnCacheHeaders: (value) => ({ 'CDN-Cache-Control': value }),
      getRuntimeServices: () => { throw new Error('Unexpected write service access'); },
      isAttestedBrowserWrite: () => false,
      logFailure: vi.fn(),
    });
    const response = await handlers.weeklyGet(new Request('https://example.test/api/v1/characters/applause/rankings/weekly'));

    expect(response.status).toBe(200);
    expect(response.headers.get('CDN-Cache-Control')).toBe(cacheControl);
    expect(await response.json()).toMatchObject({ data: { asOf: cached ? AS_OF : responseAt } });
    expect(repository.readPeriodRankings).toHaveBeenCalledTimes(cached ? 1 : 2);
  });

  it('regenerates a full snapshot with half a shareable second left', async () => {
    let nowMs = AS_OF_MS;
    const cache = createCache(() => nowMs);
    const repository = createRepository();
    const backgroundTasks = controlledBackgroundTasks();
    const service = new ApplauseRankingSnapshotService(
      repository,
      cache,
      backgroundTasks.scheduler,
    );

    await service.readFull(new Date(nowMs));
    await backgroundTasks.flush();
    nowMs += 10_500;
    const refreshed = await service.readFull(new Date(nowMs));

    expect(refreshed.asOf).toBe(new Date(nowMs).toISOString());
    expect(repository.readRankings).toHaveBeenCalledTimes(2);
  });

  it('refreshes a just-closed week once and shares it until the correction deadline', async () => {
    const rollover = Date.parse('2026-07-12T16:00:00.000Z');
    let nowMs = rollover - 3_000;
    const repository = createRepository();
    const cache = createCache(() => nowMs);
    const service = new ApplauseRankingSnapshotService(repository, cache, IMMEDIATE_BACKGROUND_TASKS);
    const live = await service.readWeekly(new Date(nowMs));
    nowMs = rollover;
    const closed = await service.readWeekly(new Date(nowMs), live.periods.week);
    expect(closed.asOf).toBe(new Date(rollover).toISOString());
    // A different service instance reuses the cached count projection.
    const other = new ApplauseRankingSnapshotService(repository, cache, IMMEDIATE_BACKGROUND_TASKS);
    nowMs += 10_500;
    await expect(other.readWeekly(new Date(nowMs), live.periods.week)).resolves.toEqual(closed);
    expect(repository.readPeriodRankings).toHaveBeenCalledTimes(2);
    nowMs = rollover + APPLAUSE_FULL_CHAIN_FRESH_MS;
    await expect(other.readWeekly(new Date(nowMs), live.periods.week)).resolves.toMatchObject({
      asOf: new Date(nowMs).toISOString(),
    });
    expect(repository.readPeriodRankings).toHaveBeenCalledTimes(3);
  });

  it('keeps current-week snapshots separate across natural periods', async () => {
    const repository = createRepository({
      readPeriodRankings: async (ids, _period, weekId) => new Map(ids.map((id) => [
        id,
        weekId === '2026-W28' ? 12 : 1,
      ])),
    });
    const service = new ApplauseRankingSnapshotService(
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
