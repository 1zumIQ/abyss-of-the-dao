// @vitest-environment jsdom

import type { SWRConfiguration } from 'swr';
import {
  afterEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';

import { makeTestRunner, type TestRunner } from '@daoyuan/effect-kit/testing';

import { WorkshopDataError } from './http';
import {
  createWorkshopDataConfiguration,
  isWorkshopDataPaused,
  workshopDataRetryDelay,
} from './provider';

type ErrorRetryCallback = NonNullable<SWRConfiguration['onErrorRetry']>;

const runners: TestRunner[] = [];

function testRunner(): TestRunner {
  const test = makeTestRunner();
  runners.push(test);
  return test;
}

afterEach(async () => {
  for (const test of runners.splice(0)) await test.dispose();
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
  it('never schedules before Retry-After', () => {
    const error = new WorkshopDataError(
      'http-status',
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

  it('performs exactly two automatic retries and preserves SWR retry lineage', async () => {
    const test = testRunner();
    const configuration = createWorkshopDataConfiguration(test.runner);
    const error = new WorkshopDataError('request-failed', 'offline');
    const revalidate = vi.fn(async () => true);

    retry(configuration, error, 1, revalidate);
    await test.advance(1_000);
    expect(revalidate).toHaveBeenLastCalledWith({ retryCount: 1 });

    retry(configuration, error, 2, revalidate);
    await test.advance(2_000);
    expect(revalidate).toHaveBeenLastCalledWith({ retryCount: 2 });

    retry(configuration, error, 3, revalidate);
    await test.advance('1 day');
    expect(revalidate).toHaveBeenCalledTimes(2);
  });

  it('waits the whole retry delay before revalidating', async () => {
    const test = testRunner();
    const configuration = createWorkshopDataConfiguration(test.runner);
    const revalidate = vi.fn(async () => true);

    retry(configuration, new WorkshopDataError('request-failed', 'offline'), 2, revalidate);
    await test.advance(1_999);
    expect(revalidate).not.toHaveBeenCalled();
    await test.advance(1);
    expect(revalidate).toHaveBeenCalledOnce();
  });

  it('does not retry once the current scope is hidden', async () => {
    const test = testRunner();
    const configuration = createWorkshopDataConfiguration(test.runner);
    const revalidate = vi.fn(async () => true);
    retry(
      configuration,
      new WorkshopDataError('http-status', 'busy', 503),
      1,
      revalidate,
    );

    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      value: 'hidden',
    });
    await test.advance('1 day');
    expect(revalidate).not.toHaveBeenCalled();
  });
});
