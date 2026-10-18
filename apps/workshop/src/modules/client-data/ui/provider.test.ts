// @vitest-environment jsdom

import type { SWRConfiguration } from 'swr';
import {
  afterEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';

import { WorkshopDataError } from './http';
import {
  createWorkshopDataConfiguration,
  isWorkshopDataPaused,
  WORKSHOP_DATA_MAX_RETRIES,
  workshopDataRetryDelay,
} from './provider';

type ErrorRetryCallback = NonNullable<SWRConfiguration['onErrorRetry']>;

afterEach(() => {
  vi.useRealTimers();
  Object.defineProperty(document, 'visibilityState', {
    configurable: true,
    value: 'visible',
  });
  Object.defineProperty(navigator, 'onLine', {
    configurable: true,
    value: true,
  });
});

function retry(
  configuration: SWRConfiguration,
  error: WorkshopDataError,
  retryCount: number,
  revalidate: Parameters<ErrorRetryCallback>[3],
) {
  const onErrorRetry = configuration.onErrorRetry;
  if (!onErrorRetry) throw new Error('Expected Workshop retry policy');
  onErrorRetry(
    error,
    'resource',
    configuration as Parameters<typeof onErrorRetry>[2],
    revalidate,
    { retryCount, dedupe: true },
  );
}

describe('Workshop SWR provider policy', () => {
  it('caps automatic retries at two attempts', () => {
    expect(WORKSHOP_DATA_MAX_RETRIES).toBe(2);
  });

  it('never schedules before Retry-After', () => {
    const error = new WorkshopDataError(
      'http',
      'busy',
      503,
      'SERVICE_UNAVAILABLE',
      8_000,
    );
    expect(workshopDataRetryDelay(error, 0)).toBe(8_000);
    expect(workshopDataRetryDelay(error, 1)).toBe(8_000);
  });

  it('uses focus/reconnect globally while disabling hidden and offline refresh', () => {
    const configuration = createWorkshopDataConfiguration();
    expect(configuration).toMatchObject({
      refreshInterval: 0,
      refreshWhenHidden: false,
      refreshWhenOffline: false,
      revalidateOnFocus: true,
      revalidateOnReconnect: true,
    });

    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      value: 'hidden',
    });
    expect(isWorkshopDataPaused()).toBe(true);
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      value: 'visible',
    });
    Object.defineProperty(navigator, 'onLine', {
      configurable: true,
      value: false,
    });
    expect(isWorkshopDataPaused()).toBe(true);
  });

  it('performs exactly two automatic retries and preserves SWR retry lineage', () => {
    vi.useFakeTimers();
    const configuration = createWorkshopDataConfiguration();
    const error = new WorkshopDataError('network', 'offline');
    const revalidate = vi.fn(async () => true);

    retry(configuration, error, 1, revalidate);
    vi.advanceTimersByTime(1_000);
    expect(revalidate).toHaveBeenLastCalledWith({ retryCount: 1 });

    retry(configuration, error, 2, revalidate);
    vi.advanceTimersByTime(2_000);
    expect(revalidate).toHaveBeenLastCalledWith({ retryCount: 2 });

    retry(configuration, error, 3, revalidate);
    vi.runAllTimers();
    expect(revalidate).toHaveBeenCalledTimes(2);
  });

  it('does not retry once the current scope is hidden', () => {
    vi.useFakeTimers();
    const configuration = createWorkshopDataConfiguration();
    const revalidate = vi.fn(async () => true);
    retry(
      configuration,
      new WorkshopDataError('http', 'busy', 503),
      1,
      revalidate,
    );

    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      value: 'hidden',
    });
    vi.runAllTimers();
    expect(revalidate).not.toHaveBeenCalled();
  });
});
