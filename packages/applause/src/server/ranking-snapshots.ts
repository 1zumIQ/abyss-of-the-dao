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

function fullFlightKey(periods: ApplausePeriods): string {
  return `full:${periods.day}:${periods.week}:${periods.month}:${periods.year}`;
}

export class ApplauseRankingSnapshotService implements ApplauseRankingSnapshots {
  private readonly weeklyFlights = new Map<string, Promise<ApplauseWeeklySnapshot>>();
  private readonly fullFlights = new Map<string, Promise<ApplauseRankingResponse>>();

  constructor(
    private readonly repository: RankingRepository,
    private readonly cache: ApplauseRankingSnapshotCache,
    private readonly backgroundTasks: ApplauseBackgroundTaskScheduler,
  ) {}

  private singleflight<T>(
    flights: Map<string, Promise<T>>,
    key: string,
    load: () => Promise<T>,
  ): Promise<T> {
    const existing = flights.get(key);
    if (existing) return existing;

    const request = load().finally(() => {
      if (flights.get(key) === request) flights.delete(key);
    });
    flights.set(key, request);
    return request;
  }

  private async getWeeklyCache(weekId: string, closed: boolean): Promise<ApplauseWeeklySnapshot | undefined> {
    try {
      return await this.cache.getWeekly(weekId, closed);
    } catch {
      return undefined;
    }
  }

  private async getFullCache(periods: ApplausePeriods): Promise<ApplauseRankingResponse | undefined> {
    try {
      return await this.cache.getFull(periods);
    } catch {
      return undefined;
    }
  }

  private scheduleCacheWrite(write: () => Promise<void>): void {
    try {
      this.backgroundTasks.schedule(async () => {
        try {
          await write();
        } catch {
          // Runtime Cache is a best-effort acceleration layer.
        }
      });
    } catch {
      // Scheduling cache work must not change a successful Redis read into a failed response.
    }
  }

  readWeekly(asOf: Date, closedWeekId?: string): Promise<ApplauseWeeklySnapshot> {
    const periods = requireValidAsOf(asOf);
    const weekId = closedWeekId ?? periods.week;
    if (closedWeekId !== undefined) {
      const end = getApplausePeriodEndMs('week', closedWeekId);
      if (end === null || end > asOf.getTime()) throw new Error('Invalid closed applause week');
    }
    const flightKey = closedWeekId === undefined ? weekId : `closed:${weekId}`;
    return this.singleflight(this.weeklyFlights, flightKey, async () => {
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
    });
  }

  readFull(asOf: Date): Promise<ApplauseRankingResponse> {
    const periods = requireValidAsOf(asOf);
    return this.singleflight(this.fullFlights, fullFlightKey(periods), async () => {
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
    });
  }
}

export function createApplauseRankingSnapshotService(
  repository: RankingRepository,
  cache: ApplauseRankingSnapshotCache,
  backgroundTasks: ApplauseBackgroundTaskScheduler,
): ApplauseRankingSnapshots {
  return new ApplauseRankingSnapshotService(repository, cache, backgroundTasks);
}
