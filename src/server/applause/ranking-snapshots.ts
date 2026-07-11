import 'server-only';

import {
  APPLAUSE_SCHEMA_VERSION,
  type ApplauseCounts,
  type ApplausePeriods,
  type ApplauseRankingResponse,
  type ApplauseWeeklyResponse,
} from '../../applause/contracts';
import { getBeijingPeriods } from '../../applause/periods';
import { ACTIVE_APPLAUSE_CHARACTERS } from '../../applause/registry';
import type { ApplauseRankingSnapshotCache } from './ranking-cache';
import type { ApplauseRepository } from './store';

const ACTIVE_CHARACTER_IDS = Object.freeze(
  ACTIVE_APPLAUSE_CHARACTERS.map(({ characterId }) => characterId),
);

export interface ApplauseRankingSnapshots {
  readWeekly(asOf: Date): Promise<ApplauseWeeklyResponse>;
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

export function projectApplauseWeeklySnapshot(
  snapshot: ApplauseRankingResponse,
): ApplauseWeeklyResponse {
  return {
    schemaVersion: APPLAUSE_SCHEMA_VERSION,
    asOf: snapshot.asOf,
    timezone: 'Asia/Shanghai',
    periods: { week: snapshot.periods.week },
    characters: snapshot.characters.map(({ characterId, counts }) => ({
      characterId,
      week: counts.week,
    })),
  };
}

export class ApplauseRankingSnapshotService implements ApplauseRankingSnapshots {
  private readonly weeklyFlights = new Map<string, Promise<ApplauseWeeklyResponse>>();
  private readonly fullFlights = new Map<string, Promise<ApplauseRankingResponse>>();

  constructor(
    private readonly repository: ApplauseRepository,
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

  private async getWeeklyCache(weekId: string): Promise<ApplauseWeeklyResponse | undefined> {
    try {
      return await this.cache.getWeekly(weekId);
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

  private scheduleCacheWrites(...writes: ReadonlyArray<() => Promise<void>>): void {
    try {
      this.backgroundTasks.schedule(async () => {
        await Promise.all(writes.map(async (write) => {
          try {
            await write();
          } catch {
            // Runtime Cache is a best-effort acceleration layer.
          }
        }));
      });
    } catch {
      // Scheduling cache work must not change a successful Redis read into a failed response.
    }
  }

  private async projectVisibleFullFlight(
    periods: ApplausePeriods,
  ): Promise<ApplauseWeeklyResponse | undefined> {
    const fullFlight = this.fullFlights.get(fullFlightKey(periods));
    if (!fullFlight) return undefined;

    try {
      return projectApplauseWeeklySnapshot(await fullFlight);
    } catch {
      // A lightweight weekly read can still succeed when the full read fails.
      return undefined;
    }
  }

  readWeekly(asOf: Date): Promise<ApplauseWeeklyResponse> {
    const periods = requireValidAsOf(asOf);
    return this.singleflight(this.weeklyFlights, periods.week, async () => {
      const weekly = await this.getWeeklyCache(periods.week);
      if (weekly) return weekly;

      const projectedFlight = await this.projectVisibleFullFlight(periods);
      if (projectedFlight) return projectedFlight;

      const full = await this.getFullCache(periods);
      if (full) {
        const projection = projectApplauseWeeklySnapshot(full);
        this.scheduleCacheWrites(() => this.cache.setWeekly(projection));
        return projection;
      }

      const lateProjectedFlight = await this.projectVisibleFullFlight(periods);
      if (lateProjectedFlight) return lateProjectedFlight;

      const weeks = await this.repository.readWeeklyRankings(ACTIVE_CHARACTER_IDS, periods.week);
      const snapshot: ApplauseWeeklyResponse = {
        schemaVersion: APPLAUSE_SCHEMA_VERSION,
        asOf: asOf.toISOString(),
        timezone: 'Asia/Shanghai',
        periods: { week: periods.week },
        characters: ACTIVE_CHARACTER_IDS.map((characterId) => ({
          characterId,
          week: requireSnapshotValue(weeks, characterId),
        })),
      };
      this.scheduleCacheWrites(() => this.cache.setWeekly(snapshot));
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
      this.scheduleCacheWrites(
        () => this.cache.setFull(snapshot),
        () => this.cache.setWeekly(projectApplauseWeeklySnapshot(snapshot)),
      );
      return snapshot;
    });
  }
}

export function createApplauseRankingSnapshotService(
  repository: ApplauseRepository,
  cache: ApplauseRankingSnapshotCache,
  backgroundTasks: ApplauseBackgroundTaskScheduler,
): ApplauseRankingSnapshots {
  return new ApplauseRankingSnapshotService(repository, cache, backgroundTasks);
}
