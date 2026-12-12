import 'server-only';

import {
  APPLAUSE_SCHEMA_VERSION,
  type ApplauseRankingResponse,
  type ApplauseWeeklySnapshot,
} from '@daoyuan/applause/protocol';
import {
  getApplausePeriodEndMs,
  getBeijingPeriods,
  type ApplauseCounts,
  type ApplausePeriods,
} from '@daoyuan/applause/domain';
import { ACTIVE_APPLAUSE_CHARACTERS } from '@daoyuan/content/character/registry';
import type { ApplauseRankingSnapshotCache } from './ranking-cache';
import type { ApplauseRepository } from '@daoyuan/applause/application';

const ACTIVE_CHARACTER_IDS = Object.freeze(
  ACTIVE_APPLAUSE_CHARACTERS.map(({ characterId }) => characterId),
);

type RankingRepository = Pick<ApplauseRepository, 'readPeriodRankings' | 'readRankings'>;

type RuntimeCacheStage = 'read-weekly' | 'read-full' | 'write';

/**
 * The Runtime Cache only accelerates Redis reads, so its failures never fail
 * a response: a read falls back to Redis and a write is skipped. Each is
 * logged as a warning so an outage of the cache stays visible.
 */
function warnRuntimeCacheFailure(stage: RuntimeCacheStage, error: unknown): void {
  console.warn(`[applause] Runtime Cache ${stage} failed; continuing without the cache.`, error);
}

export interface ApplauseRankingSnapshots {
  readWeekly(asOf: Date, closedWeekId?: string): Promise<ApplauseWeeklySnapshot>;
  readFull(asOf: Date): Promise<ApplauseRankingResponse>;
}

export interface ApplauseBackgroundTaskScheduler {
  schedule(task: () => Promise<void>): void;
}

function requireSnapshotValue<T>(snapshot: ReadonlyMap<number, T>, characterId: number): T {
  const value = snapshot.get(characterId);
  if (value === undefined) throw new Error('Incomplete applause rankings snapshot');
  return value;
}

function requireValidAsOf(asOf: Date): ApplausePeriods {
  if (!Number.isFinite(asOf.getTime())) throw new Error('Invalid applause rankings snapshot time');
  return getBeijingPeriods(asOf);
}

/**
 * Reads ranking snapshots through the Runtime Cache, falling back to Redis.
 *
 * One service lives for the isolate, so it holds no pending read: the cache
 * and Redis calls are I/O of the request that makes them, and a request whose
 * client went away abandons that I/O. Each read therefore performs its own,
 * and the Runtime Cache, not this object, is what concurrent readers share.
 */
export class ApplauseRankingSnapshotService implements ApplauseRankingSnapshots {
  constructor(
    private readonly repository: RankingRepository,
    private readonly cache: ApplauseRankingSnapshotCache,
    private readonly backgroundTasks: ApplauseBackgroundTaskScheduler,
  ) {}

  private async getWeeklyCache(weekId: string, closed: boolean): Promise<ApplauseWeeklySnapshot | undefined> {
    try {
      return await this.cache.getWeekly(weekId, closed);
    } catch (error) {
      warnRuntimeCacheFailure('read-weekly', error);
      return undefined;
    }
  }

  private async getFullCache(periods: ApplausePeriods): Promise<ApplauseRankingResponse | undefined> {
    try {
      return await this.cache.getFull(periods);
    } catch (error) {
      warnRuntimeCacheFailure('read-full', error);
      return undefined;
    }
  }

  private scheduleCacheWrite(write: () => Promise<void>): void {
    try {
      this.backgroundTasks.schedule(async () => {
        try {
          await write();
        } catch (error) {
          warnRuntimeCacheFailure('write', error);
        }
      });
    // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- after() throws only outside a request scope (prerendering, tests), where skipping the cache write is the intended outcome.
    } catch {
      // Scheduling cache work must not change a successful Redis read into a
      // failed response. Scheduling fails only where no request can carry
      // background work (prerendering, tests), so skipping the write there is
      // the intended outcome, not a cache failure to report.
    }
  }

  async readWeekly(asOf: Date, closedWeekId?: string): Promise<ApplauseWeeklySnapshot> {
    const periods = requireValidAsOf(asOf);
    const weekId = closedWeekId ?? periods.week;
    if (closedWeekId !== undefined) {
      const end = getApplausePeriodEndMs('week', closedWeekId);
      if (end === null || end > asOf.getTime()) throw new Error('Invalid closed applause week');
    }
    const weekly = await this.getWeeklyCache(weekId, closedWeekId !== undefined);
    if (weekly) return weekly;

    const weeks = await this.repository.readPeriodRankings(ACTIVE_CHARACTER_IDS, 'week', weekId);
    const snapshot: ApplauseWeeklySnapshot = {
      schemaVersion: APPLAUSE_SCHEMA_VERSION,
      asOf: asOf.toISOString(),
      timezone: 'Asia/Shanghai',
      periods: { week: weekId },
      characters: ACTIVE_CHARACTER_IDS.map((characterId) => ({
        characterId,
        week: requireSnapshotValue(weeks, characterId),
      })),
    };
    this.scheduleCacheWrite(() => this.cache.setWeekly(snapshot));
    return snapshot;
  }

  async readFull(asOf: Date): Promise<ApplauseRankingResponse> {
    const periods = requireValidAsOf(asOf);
    const cached = await this.getFullCache(periods);
    if (cached) return cached;

    const rankings = await this.repository.readRankings(ACTIVE_CHARACTER_IDS, periods);
    const snapshot: ApplauseRankingResponse = {
      schemaVersion: APPLAUSE_SCHEMA_VERSION,
      asOf: asOf.toISOString(),
      timezone: 'Asia/Shanghai',
      periods,
      characters: ACTIVE_CHARACTER_IDS.map((characterId) => ({
        characterId,
        counts: requireSnapshotValue<ApplauseCounts>(rankings, characterId),
      })),
    };
    this.scheduleCacheWrite(() => this.cache.setFull(snapshot));
    return snapshot;
  }
}

export function createApplauseRankingSnapshotService(
  repository: RankingRepository,
  cache: ApplauseRankingSnapshotCache,
  backgroundTasks: ApplauseBackgroundTaskScheduler,
): ApplauseRankingSnapshots {
  return new ApplauseRankingSnapshotService(repository, cache, backgroundTasks);
}
