'use client';

import * as Clock from 'effect/Clock';
import * as Effect from 'effect/Effect';
import * as Fiber from 'effect/Fiber';
import { useMemo, useSyncExternalStore } from 'react';
import useSWR from 'swr';

import { LIVE_STATS_FRESHNESS_MS } from '@daoyuan/cache/live-stats';
import { failWithRecordedDefects } from '@daoyuan/effect-kit/failure';
import { useEffectRunner, useScopedEffect } from '@daoyuan/effect-kit/react';
import { fork, runPromise, type EffectRunner } from '@daoyuan/effect-kit/run';

import type { WorkshopConsumerRegistryClient } from '@daoyuan/registry/client';
import {
  PackageDownloadCountsMaxItems,
  packageDownloadCountsEnvelopeSchemaV1,
  registryPackageDownloadCountsApiUrl,
} from '@daoyuan/registry/domain';
import {
  isRetryableWorkshopDataError,
  requestWorkshopData,
  retryWorkshopDataAfter,
  WorkshopDataError,
  workshopDataRetryDelay,
} from '@daoyuan/workshop-client/data';
import { workshopDataFailureDetails } from '@daoyuan/workshop-client/shell/client-http';
import { reportUnfiledWorkshopClientFailure } from '@daoyuan/workshop-observability/browser-reporter';
import type { WorkshopFailureDetailsData } from '@daoyuan/workshop-observability/support';

import { useWorkshopConsumerRegistry } from '@daoyuan/registry/ui/client/session/WorkshopConsumerRegistryContext';
import { portStep } from '@daoyuan/effect-kit/ports';


// A null value means a successful read omitted the package: the current Registry
// no longer lists it, so this page's pinned generation has no count to rank.
type Count = Readonly<{ value: number | null; expiresAt: number }>;
/** A transient failure is either awaiting a timed retry or, after exhaustion, a new focus or reconnect. */
type FailedCount = Readonly<{
  error: unknown;
  retries: number;
  retryAt: number | null;
  resumeAt: number | null;
}>;
const emptyCounts: ReadonlyMap<string, Count | FailedCount> = new Map();

const COUNTS_REPORT = { subsystem: 'registry', operation: 'get_package_counts' } as const;

let nextCacheId = 0;

class DownloadCountCache {
  readonly id = nextCacheId++;
  // A missing entry has not been read.
  #counts = emptyCounts;
  readonly #flights = new Map<string, Fiber.Fiber<void>>();
  readonly #listeners = new Set<() => void>();

  readonly subscribe = (listener: () => void) => {
    this.#listeners.add(listener);
    return () => { this.#listeners.delete(listener); };
  };

  readonly getSnapshot = () => this.#counts;

  /** A user retry can also retry permanent errors. Resume only resets exhausted transient errors. */
  retryNow(packageIds: readonly string[], resumeTime?: number) {
    this.#publish(packageIds, (id) => {
      const count = this.#counts.get(id);
      if (!count || !('error' in count)) return undefined;
      if (resumeTime !== undefined && (count.resumeAt === null || count.resumeAt > resumeTime)) return undefined;
      return { error: count.error, retries: 0, retryAt: 0, resumeAt: null };
    });
  }

  /** `now` is the wall clock a count's freshness is measured on. */
  revalidate(packageIds: readonly string[], now: () => number, runner: EffectRunner): Promise<null> {
    return runPromise(this.#revalidate(packageIds, now, runner), { runner });
  }

  #revalidate(packageIds: readonly string[], now: () => number, runner: EffectRunner): Effect.Effect<null> {
    return Effect.suspend(() => {
      const pending = new Set<Fiber.Fiber<void>>();
      const missing: string[] = [];
      const checkedAt = now();
      for (const id of packageIds) {
        const flight = this.#flights.get(id);
        if (flight) pending.add(flight);
        else {
          const count = this.#counts.get(id);
          if (count === undefined || ('error' in count
            ? count.retryAt !== null && count.retryAt <= checkedAt
            : count.expiresAt <= checkedAt)) missing.push(id);
        }
      }
      for (let offset = 0; offset < missing.length; offset += PackageDownloadCountsMaxItems) {
        const batch = missing.slice(offset, offset + PackageDownloadCountsMaxItems);
        const flight = fork(this.#loadBatch(batch, now), { runner });
        for (const id of batch) this.#flights.set(id, flight);
        flight.addObserver(() => {
          for (const id of batch) {
            if (this.#flights.get(id) === flight) this.#flights.delete(id);
          }
        });
        pending.add(flight);
      }
      return Fiber.awaitAll(pending).pipe(Effect.as(null));
    });
  }

  #loadBatch(packageIds: readonly string[], now: () => number): Effect.Effect<void> {
    return portStep(() => requestWorkshopData(
      registryPackageDownloadCountsApiUrl(packageIds),
      packageDownloadCountsEnvelopeSchemaV1,
      COUNTS_REPORT,
      { cache: 'default', credentials: 'omit' },
    )).pipe(
      Effect.flatMap(({ data: { items, asOf } }) => Effect.sync(() => {
        const values = new Map(items.map(({ packageId, downloadCount }) => [packageId, downloadCount]));
        const expiresAt = Math.min(Date.parse(asOf), now()) + LIVE_STATS_FRESHNESS_MS;
        this.#publish(packageIds, (id) => ({ value: values.get(id) ?? null, expiresAt }));
      })),
      failWithRecordedDefects,
      // The request files its own failure; a bug in publishing its answer is reported here.
      Effect.catch((error) => Effect.sync(() => {
        reportUnfiledWorkshopClientFailure(error, COUNTS_REPORT);
        const failedAt = now();
        const resumeAt = error instanceof WorkshopDataError && isRetryableWorkshopDataError(error)
          ? failedAt + (error.retryAfterMilliseconds ?? 0) : null;
        this.#publish(packageIds, (id) => {
          const previous = this.#counts.get(id);
          const retries = previous && 'error' in previous ? previous.retries : 0;
          const delay = error instanceof WorkshopDataError ? workshopDataRetryDelay(error, retries) : null;
          return {
            error,
            retries: retries + 1,
            retryAt: delay === null ? null : failedAt + delay,
            resumeAt: delay === null ? resumeAt : null,
          };
        });
      })),
    );
  }

  #publish(packageIds: readonly string[], readCount: (id: string) => Count | FailedCount | undefined) {
    const counts = new Map(this.#counts);
    for (const id of packageIds) {
      const count = readCount(id);
      if (count) counts.set(id, count);
    }
    this.#counts = counts;
    this.#listeners.forEach((listener) => listener());
  }
}

// A consumer client pins exactly one verified Registry generation. The provider
// replaces the client when it replaces that session, so old flights can only
// update their own cache.
const caches = new WeakMap<WorkshopConsumerRegistryClient, DownloadCountCache>();

function getCache(client: WorkshopConsumerRegistryClient) {
  let cache = caches.get(client);
  if (!cache) {
    cache = new DownloadCountCache();
    caches.set(client, cache);
  }
  return cache;
}

const runnerClocks = new WeakMap<EffectRunner, () => number>();

/** The runner's wall clock, one function per runner so SWR's options stay stable. */
function runnerWallClock(runner: EffectRunner): () => number {
  let now = runnerClocks.get(runner);
  if (!now) {
    now = () => runner.runSync(Clock.currentTimeMillis);
    runnerClocks.set(runner, now);
  }
  return now;
}

const subscribeEmpty = () => () => undefined;
const getEmptyCounts = () => emptyCounts;

export function usePackageDownloadCounts(packageIds: readonly string[]): Readonly<{
  counts: ReadonlyMap<string, number> | null;
  /** A count request failed; retry reads the failed packages again. */
  failed: boolean;
  /** The first failed count request; null while the Registry itself is what failed. */
  failure: WorkshopFailureDetailsData | null;
  /** A read is running again after a failure; `failed` stays set until it answers. */
  retrying: boolean;
  /**
   * Every package has been read, and a successful read omitted at least one: the current Registry no longer lists
   * it. Reading the same pinned selection again cannot recover; only a fresh Registry generation can.
   */
  unlisted: boolean;
  retry: () => void;
}> {
  const registry = useWorkshopConsumerRegistry();
  const runner = useEffectRunner();
  const now = runnerWallClock(runner);
  const cache = registry.registrySnapshotSource ? getCache(registry.consumerRegistry) : null;
  const ids = useMemo(() => [...new Set(packageIds)].sort(), [packageIds]);
  const snapshot = useSyncExternalStore(
    cache?.subscribe ?? subscribeEmpty,
    cache?.getSnapshot ?? getEmptyCounts,
    getEmptyCounts,
  );

  // SWR owns focus and reconnect. Failed packages keep their own retry budgets
  // as a search changes the selection or batches with different outcomes overlap.
  const { mutate, isValidating } = useSWR(
    cache && ids.length > 0 ? ['workshop-registry-download-counts', cache.id, ids] : null,
    () => cache?.revalidate(ids, now, runner),
    { shouldRetryOnError: false, dedupingInterval: 0 },
  );
  const { counts, failure, unlisted, retryAt, exhausted } = useMemo(() => {
    const known = new Map<string, number>();
    let failed: FailedCount | null = null;
    let omitted = false;
    let unread = false;
    let retryAt: number | null = null;
    const exhausted: string[] = [];
    for (const id of ids) {
      const count = snapshot.get(id);
      if (count === undefined) unread = true;
      else if ('error' in count) {
        failed ??= count;
        if (count.resumeAt !== null) exhausted.push(id);
        if (count.retryAt !== null && (retryAt === null || count.retryAt < retryAt)) retryAt = count.retryAt;
      } else if (count.value === null) omitted = true;
      else known.set(id, count.value);
    }
    return {
      counts: known.size > 0 ? known : null,
      failure: failed && workshopDataFailureDetails(failed.error),
      unlisted: omitted && !unread,
      retryAt,
      exhausted,
    };
  }, [ids, snapshot]);
  useScopedEffect(() => {
    if (retryAt === null || isValidating) return undefined;
    return retryWorkshopDataAfter(retryAt - now(), () => { void mutate(); });
  }, [isValidating, mutate, now, retryAt]);

  // A new selection must not restart exhausted retries. Only a focus or reconnect
  // revalidation of this otherwise idle key can renew their budget.
  useSWR(
    cache && exhausted.length ? ['workshop-registry-download-resume', cache.id, exhausted] : null,
    () => {
      cache?.retryNow(exhausted, now());
      return mutate();
    },
    { fallbackData: null, revalidateIfStale: false, revalidateOnMount: false, shouldRetryOnError: false },
  );

  return {
    counts,
    failure,
    retrying: failure !== null && isValidating,
    failed: failure !== null || (cache === null && registry.status === 'failed'),
    unlisted,
    retry: () => {
      cache?.retryNow(ids);
      fork(
        // The package cache or the Registry session shows the failure.
        Effect.ignore(portStep(() => (cache ? mutate() : registry.retry()))),
        { runner },
      );
    },
  };
}

export function usePackageDownloadCount(packageId: string): number | null {
  const ids = useMemo(() => [packageId], [packageId]);
  return usePackageDownloadCounts(ids).counts?.get(packageId) ?? null;
}
