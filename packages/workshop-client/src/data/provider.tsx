'use client';
import { useMemo, type ReactNode } from 'react';
import {
  SWRConfig,
  type Arguments,
  type BareFetcher,
  type Key,
  type Middleware,
  type MutatorCallback,
  type MutatorOptions,
  type ScopedMutator,
  type SWRConfiguration,
  useSWRConfig,
} from 'swr';

import {
  isRetryableWorkshopDataError,
  WorkshopDataError,
} from './http';

const WORKSHOP_DATA_MAX_RETRIES = 2;

export function workshopDataRetryDelay(
  error: WorkshopDataError,
  retryCount: number,
): number {
  const exponentialDelay = 1_000 * (2 ** retryCount);
  return Math.max(error.retryAfterMilliseconds ?? 0, exponentialDelay);
}

export function isWorkshopDataPaused(): boolean {
  if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
    return true;
  }
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}

export const workshopDataRetryConfiguration = {
  isPaused: isWorkshopDataPaused,
  shouldRetryOnError: isRetryableWorkshopDataError,
  onErrorRetry(error, _key, _configuration: unknown, revalidate, context) {
    if (
      !isRetryableWorkshopDataError(error)
      || context.retryCount > WORKSHOP_DATA_MAX_RETRIES
    ) {
      return;
    }
    const delay = workshopDataRetryDelay(
      error,
      Math.max(0, context.retryCount - 1),
    );
    window.setTimeout(() => {
      if (!isWorkshopDataPaused()) {
        void revalidate({ retryCount: context.retryCount });
      }
    }, delay);
  },
} satisfies Pick<
  SWRConfiguration<unknown, WorkshopDataError>,
  'isPaused' | 'shouldRetryOnError' | 'onErrorRetry'
>;

export function createWorkshopDataConfiguration(): SWRConfiguration<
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
    ...workshopDataRetryConfiguration,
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

function createWorkshopDataScopeMiddleware(scopeKey: string): Middleware {
  const middleware = (useSWRNext: Parameters<Middleware>[0]) => (
    key: Key,
    fetcher: BareFetcher | null,
    configuration: SWRConfiguration,
  ) => {
    const scopedFetcher: BareFetcher | null = fetcher
      ? (scopedKey: Arguments) => {
        if (!isScopedWorkshopDataKey(scopedKey, scopeKey)) {
          throw new TypeError('Workshop data fetch escaped its cache scope');
        }
        return fetcher(scopedKey[2]);
      }
      : null;
    return useSWRNext(
      scopeWorkshopDataKey(scopeKey, key) as never,
      scopedFetcher as never,
      configuration as never,
    );
  };
  return middleware as Middleware;
}

type ScopedMutateTarget =
  | Arguments
  | ((key?: Arguments) => boolean);

function createWorkshopDataScopedMutator(
  mutate: ScopedMutator,
  scopeKey: string,
): ScopedMutator {
  return ((
    target: ScopedMutateTarget,
    data?: unknown | Promise<unknown> | MutatorCallback<unknown>,
    options?: boolean | MutatorOptions<unknown>,
  ) => {
    if (typeof target === 'function') {
      const filter = target as (key?: Arguments) => boolean;
      return mutate(
        (candidate?: Arguments) => (
          candidate !== undefined
          && isScopedWorkshopDataKey(candidate, scopeKey)
          && filter(candidate[2])
        ),
        data,
        options,
      );
    }
    return mutate(
      scopeResolvedWorkshopDataKey(scopeKey, target),
      data,
      options,
    );
  }) as ScopedMutator;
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
  return <SWRConfig value={value}>{children}</SWRConfig>;
}

export function WorkshopDataProvider({
  children,
  scopeKey,
}: Readonly<{
  children: ReactNode;
  scopeKey?: string;
}>) {
  const configuration = useMemo(
    () => createWorkshopDataConfiguration(),
    [],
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
