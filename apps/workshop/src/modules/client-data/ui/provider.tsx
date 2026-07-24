'use client';

import { useMemo, type ReactNode } from 'react';
import { SWRConfig, type SWRConfiguration } from 'swr';

import {
  isRetryableWorkshopDataError,
  WorkshopDataError,
} from './http';

export const WORKSHOP_DATA_MAX_RETRIES = 2;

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
    isPaused: isWorkshopDataPaused,
    shouldRetryOnError: isRetryableWorkshopDataError,
    onErrorRetry(error, _key, _configuration, revalidate, context) {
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
  };
}

export function WorkshopDataProvider({
  children,
}: Readonly<{ children: ReactNode }>) {
  const configuration = useMemo(
    () => createWorkshopDataConfiguration(),
    [],
  );
  return <SWRConfig value={configuration}>{children}</SWRConfig>;
}
