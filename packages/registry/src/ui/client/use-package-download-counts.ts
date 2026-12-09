'use client';

import * as Clock from 'effect/Clock';
import { useMemo, useSyncExternalStore } from 'react';
import useSWR from 'swr';

import { useEffectRunner } from '@daoyuan/effect-kit/react';
import type { EffectRunner } from '@daoyuan/effect-kit/run';

import type { WorkshopConsumerRegistryClient } from '@daoyuan/registry/client';
import {
  PackageDownloadCountsMaxItems,
  packageDownloadCountsEnvelopeSchemaV1,
  registryPackageDownloadCountsApiUrl,
} from '@daoyuan/registry/domain';
import {
  createWorkshopDataRetryConfiguration,
  isRetryableWorkshopDataError,
  requestWorkshopData,
} from '@daoyuan/workshop-client/data';

import { useWorkshopConsumerRegistry } from '@daoyuan/registry/ui/client/session/WorkshopConsumerRegistryContext';

const COUNT_FRESHNESS_MS = 15_000;
// A null value means a successful read omitted the package: the current Registry
// no longer lists it, so this page's pinned generation has no count to rank.
type Count = Readonly<{ value: number | null; expiresAt: number }>;
const emptyCounts: ReadonlyMap<string, Count | null> = new Map();

let nextCacheId = 0;

class DownloadCountCache {
  readonly id = nextCacheId++;
  // A missing entry has not been read; null means the last read failed.
  #counts = emptyCounts;
  readonly #flights = new Map<string, Promise<void>>();
  readonly #listeners = new Set<() => void>();

  readonly subscribe = (listener: () => void) => {
    this.#listeners.add(listener);
    return () => { this.#listeners.delete(listener); };
  };

  readonly getSnapshot = () => this.#counts;

  /** `now` is the wall clock a count's freshness is measured on. */
  async revalidate(packageIds: readonly string[], now: () => number) {
    const pending = new Set<Promise<void>>();
    const missing: string[] = [];
    const checkedAt = now();
    for (const id of packageIds) {
      const flight = this.#flights.get(id);
      if (flight) pending.add(flight);
      else if ((this.#counts.get(id)?.expiresAt ?? 0) <= checkedAt) missing.push(id);
    }
    for (let offset = 0; offset < missing.length; offset += PackageDownloadCountsMaxItems) {
      const batch = missing.slice(offset, offset + PackageDownloadCountsMaxItems);
      const flight = this.#loadBatch(batch, now).finally(() => {
        for (const id of batch) this.#flights.delete(id);
      });
      for (const id of batch) this.#flights.set(id, flight);
      pending.add(flight);
    }
    const results = await Promise.allSettled(pending);
    // Keep successful batches. Let SWR apply its existing bounded retry policy
    // to transport failures, including a retryable error after another batch's 4xx.
    const failures = results.filter((result) => result.status === 'rejected');
    const failure = failures.find(({ reason }) => isRetryableWorkshopDataError(reason)) ?? failures[0];
    if (failure) throw failure.reason;
    return null;
  }

  async #loadBatch(packageIds: readonly string[], now: () => number) {
    try {
      const { data: { items, asOf } } = await requestWorkshopData(
        registryPackageDownloadCountsApiUrl(packageIds),
        packageDownloadCountsEnvelopeSchemaV1,
        { cache: 'default', credentials: 'omit' },
      );
      const values = new Map(items.map(({ packageId, downloadCount }) => [packageId, downloadCount]));
      const expiresAt = Math.min(Date.parse(asOf), now()) + COUNT_FRESHNESS_MS;
      this.#publish(packageIds, (id) => ({ value: values.get(id) ?? null, expiresAt }));
    } catch (error) {
      this.#publish(packageIds, () => null);
      throw error;
    }
  }

  #publish(packageIds: readonly string[], readCount: (id: string) => Count | null) {
    const counts = new Map(this.#counts);
    for (const id of packageIds) counts.set(id, readCount(id));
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
  const retryConfiguration = useMemo(() => createWorkshopDataRetryConfiguration(runner), [runner]);
  const cache = registry.registrySnapshotSource ? getCache(registry.consumerRegistry) : null;
  const ids = useMemo(() => [...new Set(packageIds)].sort(), [packageIds]);
  const snapshot = useSyncExternalStore(
    cache?.subscribe ?? subscribeEmpty,
    cache?.getSnapshot ?? getEmptyCounts,
    getEmptyCounts,
  );

  // SWR supplies the focus/reconnect and retry lifecycle. Values and flights
  // live in the generation's per-ID cache, shared across all selections.
  const { mutate } = useSWR(
    cache && ids.length > 0 ? ['workshop-registry-download-counts', cache.id, ids] : null,
    () => cache?.revalidate(ids, now),
    { ...retryConfiguration, dedupingInterval: 0 },
  );
  const { counts, failed, unlisted } = useMemo(() => {
    const known = new Map<string, number>();
    let failed = false;
    let omitted = false;
    let unread = false;
    for (const id of ids) {
      const count = snapshot.get(id);
      if (count === undefined) unread = true;
      else if (count === null) failed = true;
      else if (count.value === null) omitted = true;
      else known.set(id, count.value);
    }
    return { counts: known.size > 0 ? known : null, failed, unlisted: omitted && !unread };
  }, [ids, snapshot]);

  return {
    counts,
    failed: failed || (cache === null && registry.status === 'failed'),
    unlisted,
    // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- a failed retry is shown through `failed`: SWR keeps the read's error and the session its failure state
    retry: () => { void (cache ? mutate() : registry.retry()).catch(() => undefined); },
  };
}

export function usePackageDownloadCount(packageId: string): number | null {
  const ids = useMemo(() => [packageId], [packageId]);
  return usePackageDownloadCounts(ids).counts?.get(packageId) ?? null;
}
