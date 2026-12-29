'use client';
import * as Effect from 'effect/Effect';
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import {
  SWRConfig,
  unstable_serialize,
  type Arguments,
  type BareFetcher,
  type Key,
  type Middleware,
  type MutatorCallback,
  type MutatorOptions,
  type ScopedMutator,
  type State,
  type SWRConfiguration,
  useSWRConfig,
} from 'swr';

import { useEffectRunner } from '@daoyuan/effect-kit/react';
import { portStep } from '@daoyuan/effect-kit/ports';
import { fork, liveRunner, runPromise, type EffectRunner } from '@daoyuan/effect-kit/run';
import { timerSleep } from '@daoyuan/effect-kit/timers';

import {
  isRetryableWorkshopDataError,
  WorkshopDataError,
} from './http';

const WORKSHOP_DATA_MAX_RETRIES = 2;

/** Delay after `retryCount` retries already made, or null when automatic retries should stop. */
export function workshopDataRetryDelay(
  error: WorkshopDataError,
  retryCount: number,
): number | null {
  if (!isRetryableWorkshopDataError(error) || retryCount >= WORKSHOP_DATA_MAX_RETRIES) return null;
  const exponentialDelay = 1_000 * (2 ** retryCount);
  return Math.max(error.retryAfterMilliseconds ?? 0, exponentialDelay);
}

/**
 * Whether scheduled work (a retry timer or a poll) should skip its read: the
 * page is hidden or offline. SWR's own periodic refresh is gated by
 * `refreshWhenHidden` and `refreshWhenOffline`, and explicit reads always run.
 */
export function isWorkshopDataPaused(): boolean {
  if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
    return true;
  }
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}

/** Focus and reconnect resume reads whose retry time passes while hidden or offline. */
export function retryWorkshopDataAfter(delay: number, retry: () => void) {
  return timerSleep(delay).pipe(Effect.andThen(Effect.sync(() => {
    if (!isWorkshopDataPaused()) retry();
  })));
}

type WorkshopDataRetryConfiguration = Pick<
  SWRConfiguration<unknown, WorkshopDataError>,
  'shouldRetryOnError' | 'onErrorRetry'
>;

/**
 * The Workshop's SWR retry policy, its waits on `runner`'s clock. A retry
 * whose wait ends while the page is hidden or offline is dropped; focus and
 * reconnect revalidate instead.
 */
export function createWorkshopDataRetryConfiguration(
  runner: EffectRunner = liveRunner,
) {
  return {
    shouldRetryOnError: isRetryableWorkshopDataError,
    onErrorRetry(error, _key, _configuration: unknown, revalidate, context) {
      const delay = workshopDataRetryDelay(
        error,
        Math.max(0, context.retryCount - 1),
      );
      if (delay === null) return;
      fork(retryWorkshopDataAfter(delay, () => { void revalidate({ retryCount: context.retryCount }); }), { runner });
    },
  } satisfies WorkshopDataRetryConfiguration;
}

export const workshopDataRetryConfiguration = createWorkshopDataRetryConfiguration();

export function createWorkshopDataConfiguration(
  runner: EffectRunner = liveRunner,
): SWRConfiguration<
  unknown,
  WorkshopDataError
> {
  return {
    provider: () => new Map(),
    refreshInterval: 0,
    refreshWhenHidden: false,
    refreshWhenOffline: false,
    revalidateOnFocus: true,
    revalidateOnReconnect: true,
    ...createWorkshopDataRetryConfiguration(runner),
  };
}

const WORKSHOP_DATA_SCOPE_MARKER = Object.freeze({
  kind: 'workshop-private-data-scope',
});

type ScopedWorkshopDataKey = readonly [
  typeof WORKSHOP_DATA_SCOPE_MARKER,
  string,
  Arguments,
];

function isScopedWorkshopDataKey(
  value: Arguments,
  scopeKey: string,
): value is ScopedWorkshopDataKey {
  return Array.isArray(value)
    && value.length === 3
    && value[0] === WORKSHOP_DATA_SCOPE_MARKER
    && value[1] === scopeKey;
}

function scopeResolvedWorkshopDataKey(
  scopeKey: string,
  key: Arguments,
): Arguments {
  return key
    ? [WORKSHOP_DATA_SCOPE_MARKER, scopeKey, key] as const
    : key;
}

function scopeWorkshopDataKey(scopeKey: string, key: Key): Key {
  if (typeof key !== 'function') {
    return scopeResolvedWorkshopDataKey(scopeKey, key);
  }
  const resolveKey = key as (...arguments_: readonly unknown[]) => Arguments;
  return (...arguments_: readonly unknown[]) => scopeResolvedWorkshopDataKey(
    scopeKey,
    resolveKey(...arguments_),
  );
}

/**
 * SWR's `keepPreviousData` value belongs to the hook and ignores its key, so it would carry one
 * account's page into the next account's scope. The option therefore applies only once the hook has
 * data of the current scope, which replaces the value SWR kept. A hook that also has `fallbackData`
 * is not covered: the fallback counts as data while SWR still holds the older value.
 */
function createWorkshopDataScopeMiddleware(scopeKey: string): Middleware {
  return (useSWRNext) => <Data, Failure>(
    key: Key,
    fetcher: BareFetcher<Data> | null,
    configuration: SWRConfiguration<Data, Failure, BareFetcher<Data>>,
  ) => {
    const scopedFetcher: BareFetcher<Data> | null = fetcher
      ? (scopedKey: Arguments) => {
        if (!isScopedWorkshopDataKey(scopedKey, scopeKey)) {
          throw new TypeError('Workshop data fetch escaped its cache scope');
        }
        return fetcher(scopedKey[2]);
      }
      : null;
    const [keptScopeKey, setKeptScopeKey] = useState(scopeKey);
    const response = useSWRNext<Data, Failure>(scopeWorkshopDataKey(scopeKey, key), scopedFetcher, {
      ...configuration,
      keepPreviousData: configuration.keepPreviousData && keptScopeKey === scopeKey,
    });
    // Reading `data` subscribes the hook to it, so read it only while the scope is unsettled.
    if (keptScopeKey !== scopeKey && response.data !== undefined) setKeptScopeKey(scopeKey);
    return response;
  };
}

type ScopedMutateTarget =
  | Arguments
  | ((key?: Arguments) => boolean);

/**
 * Places a mutation's key in the scope. The data and options pass through only when the caller
 * gave them: SWR reads `mutate(key)` as "revalidate" but `mutate(key, undefined)` as "set the data
 * to undefined", which would blank every scoped resource while it revalidates.
 */
function createWorkshopDataScopedMutator(
  mutate: ScopedMutator,
  scopeKey: string,
): ScopedMutator {
  return ((
    target: ScopedMutateTarget,
    ...rest: [
      data?: unknown | Promise<unknown> | MutatorCallback<unknown>,
      options?: boolean | MutatorOptions<unknown>,
    ]
  ) => {
    if (typeof target === 'function') {
      const filter = target as (key?: Arguments) => boolean;
      return (mutate as (...arguments_: unknown[]) => Promise<unknown>)(
        (candidate?: Arguments) => (
          candidate !== undefined
          && isScopedWorkshopDataKey(candidate, scopeKey)
          && filter(candidate[2])
        ),
        ...rest,
      );
    }
    return (mutate as (...arguments_: unknown[]) => Promise<unknown>)(
      scopeResolvedWorkshopDataKey(scopeKey, target),
      ...rest,
    );
  }) as ScopedMutator;
}

/** The scope the nearest provider places its keys in, so a reload can find their cache entries. */
const WorkshopDataScopeContext = createContext<string | undefined>(undefined);

/** The opaque lifetime of private reads, including pending reads outside SWR. */
export function useWorkshopDataScope() {
  return useContext(WorkshopDataScopeContext);
}

/** Looks up the same actor-scoped entry as a mounted hook, including between visits. */
export function useWorkshopDataCacheEntry(): (key: Arguments) => State<unknown, unknown> | undefined {
  const { cache } = useSWRConfig();
  const scopeKey = useWorkshopDataScope();
  return useCallback((key: Arguments) => cache.get(unstable_serialize(
    scopeKey === undefined ? key : scopeResolvedWorkshopDataKey(scopeKey, key),
  )), [cache, scopeKey]);
}

/**
 * Revalidates resources and rejects with the first failure when any of them did not reload. SWR's
 * mutate(key) resolves with the previous data even when the fetch fails, so a committed command
 * could not otherwise tell a reloaded projection from a stale one. After its revalidation each
 * resource's cache entry holds the outcome; the hooks keep showing their last data either way.
 * SWR revalidates only a resource a mounted hook shows and leaves any other entry untouched, so
 * an untouched entry's error is an earlier read's and no view shows it.
 */
export function useWorkshopDataReload(): (keys: readonly Arguments[]) => Promise<void> {
  const { mutate } = useSWRConfig();
  const entry = useWorkshopDataCacheEntry();
  return useCallback((keys) => runPromise(Effect.gen(function* () {
    const before = keys.map(entry);
    yield* portStep(() => Promise.all(keys.map((key) => mutate(key))));
    for (const [index, key] of keys.entries()) {
      const cached = entry(key);
      if (cached !== before[index] && cached?.error !== undefined) return yield* Effect.fail(cached.error);
    }
  })), [entry, mutate]);
}

function WorkshopScopedDataConfiguration({
  children,
  scopeKey,
}: Readonly<{
  children: ReactNode;
  scopeKey: string;
}>) {
  const parent = useSWRConfig();
  const value = useMemo(() => ({
    mutate: createWorkshopDataScopedMutator(parent.mutate, scopeKey),
    use: [createWorkshopDataScopeMiddleware(scopeKey)],
  }), [parent.mutate, scopeKey]);
  return (
    <SWRConfig value={value}>
      <WorkshopDataScopeContext.Provider value={scopeKey}>{children}</WorkshopDataScopeContext.Provider>
    </SWRConfig>
  );
}

export function WorkshopDataProvider({
  children,
  scopeKey,
}: Readonly<{
  children: ReactNode;
  scopeKey?: string;
}>) {
  const runner = useEffectRunner();
  const configuration = useMemo(
    () => createWorkshopDataConfiguration(runner),
    [runner],
  );
  return (
    <SWRConfig value={configuration}>
      {scopeKey === undefined
        ? children
        : (
          <WorkshopScopedDataConfiguration scopeKey={scopeKey}>
            {children}
          </WorkshopScopedDataConfiguration>
        )}
    </SWRConfig>
  );
}
