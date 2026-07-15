import 'server-only';

import {
  APPLAUSE_SCHEMA_VERSION,
  type ApplauseCounts,
  type ApplausePeriods,
  type ApplauseRankingResponse,
  type ApplauseWeeklySnapshot,
} from '@/modules/catalog/applause/protocol';
import { getBeijingPeriods, getPreviousBeijingWeekId } from '@/modules/catalog/applause/domain';
import { ACTIVE_APPLAUSE_CHARACTERS } from '@/modules/catalog/applause/domain';
import {
  resolveFeaturedTopByVersion,
  unavailableFeaturedTopByVersion,
  type FeaturedTopDatasetLoader,
} from './featured-top';
import type { ApplauseRankingSnapshotCache } from './ranking-cache';
import type { ApplauseRepository } from '@/modules/catalog/applause/application';

const ACTIVE_CHARACTER_IDS = Object.freeze(
  ACTIVE_APPLAUSE_CHARACTERS.map(({ characterId }) => characterId),
);

export interface ApplauseRankingSnapshots {
  readWeekly(asOf: Date): Promise<ApplauseWeeklySnapshot>;
  readFull(asOf: Date): Promise<ApplauseRankingResponse>;
}

export interface ApplauseBackgroundTaskScheduler {
  schedule(task: () => Promise<void>): void;
}

export type ApplauseRankingCatalogPolicy = {
  publishedVersionKeys: readonly string[];
  loadFeaturedTopDataset: FeaturedTopDatasetLoader;
};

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
    private readonly repository: ApplauseRepository,
    private readonly cache: ApplauseRankingSnapshotCache,
    private readonly backgroundTasks: ApplauseBackgroundTaskScheduler,
    private readonly catalogPolicy: ApplauseRankingCatalogPolicy,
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

  private async getWeeklyCache(weekId: string): Promise<ApplauseWeeklySnapshot | undefined> {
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

  readWeekly(asOf: Date): Promise<ApplauseWeeklySnapshot> {
    const periods = requireValidAsOf(asOf);
    return this.singleflight(this.weeklyFlights, periods.week, async () => {
      const weekly = await this.getWeeklyCache(periods.week);
      if (weekly) return weekly;

      const previousWeekId = getPreviousBeijingWeekId(asOf);
      const weeks = await this.repository.readWeeklyRankingPair(
        ACTIVE_CHARACTER_IDS,
        periods.week,
        previousWeekId,
      );
      let featuredTopByVersion = unavailableFeaturedTopByVersion(
        this.catalogPolicy.publishedVersionKeys,
      );
      try {
        featuredTopByVersion = await resolveFeaturedTopByVersion({
          currentWeekId: periods.week,
          previousWeekId,
          currentCounts: weeks.current,
          previousCounts: weeks.previous,
          publishedVersionKeys: this.catalogPolicy.publishedVersionKeys,
          loadDataset: this.catalogPolicy.loadFeaturedTopDataset,
        });
      } catch {
        // Historical Top N is optional. Current-week rankings remain authoritative.
      }
      const snapshot: ApplauseWeeklySnapshot = {
        schemaVersion: APPLAUSE_SCHEMA_VERSION,
        asOf: asOf.toISOString(),
        timezone: 'Asia/Shanghai',
        periods: { week: periods.week },
        characters: ACTIVE_CHARACTER_IDS.map((characterId) => ({
          characterId,
          week: requireSnapshotValue(weeks.current, characterId),
        })),
        featuredTopByVersion,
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
      this.scheduleCacheWrites(() => this.cache.setFull(snapshot));
      return snapshot;
    });
  }
}

export function createApplauseRankingSnapshotService(
  repository: ApplauseRepository,
  cache: ApplauseRankingSnapshotCache,
  backgroundTasks: ApplauseBackgroundTaskScheduler,
  catalogPolicy: ApplauseRankingCatalogPolicy,
): ApplauseRankingSnapshots {
  return new ApplauseRankingSnapshotService(repository, cache, backgroundTasks, catalogPolicy);
}
