/** @vitest-environment jsdom */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getClient, getCurrentScope } from '@sentry/browser';
import type { Envelope, ErrorEvent } from '@sentry/core';
import * as Sentry from '@sentry/nextjs';

const delivered = vi.hoisted(() => [] as Envelope[]);

vi.mock('@sentry/browser', async () => {
  const sdk = await vi.importActual<typeof import('@sentry/browser')>('@sentry/browser');
  return {
    ...sdk,
    makeFetchTransport: () => ({
      send: (envelope: Envelope) => {
        delivered.push(envelope);
        return Promise.resolve({ statusCode: 200 });
      },
      flush: () => Promise.resolve(true),
    }),
  };
});

// Vitest resolves Next's server entry; these APIs are its real browser SDK exports.
vi.mock('@sentry/nextjs', async () => import('@sentry/browser'));

import { initializeWorkshopBrowserObservability } from './bootstrap';
import { writeWorkshopErrorReportingPreference } from './error-reporting-preference';

const dsn = 'https://public@sentry.example/42';

beforeEach(() => {
  delivered.length = 0;
  writeWorkshopErrorReportingPreference(false);
});

afterEach(async () => {
  await getClient()?.close(1_000);
  getCurrentScope().setClient(undefined);
  vi.restoreAllMocks();
});

describe('Workshop browser Sentry initialization', () => {
  it('rejects an invalid destination and contains SDK initialization failure', () => {
    expect(initializeWorkshopBrowserObservability('invalid')).toBe(false);
    expect(getClient()).toBeUndefined();
    vi.spyOn(Sentry, 'init').mockImplementationOnce(() => { throw new Error('SDK unavailable'); });
    expect(initializeWorkshopBrowserObservability(dsn)).toBe(false);
    expect(delivered).toEqual([]);
  });

  it.each(['error', 'unhandledrejection'] as const)('delivers a global %s with linked causes only while consented', async (kind) => {
    expect(initializeWorkshopBrowserObservability(dsn)).toBe(true);
    const client = getClient()!;
    const raise = (error: Error) => {
      // jsdom has a separate window; invoke the platform callback registered on the SDK's global.
      if (kind === 'error') globalThis.onerror!(error.message, 'https://example.test/workshop.js', 8, 4, error);
      else globalThis.onunhandledrejection!.call(window, { reason: error } as PromiseRejectionEvent);
    };
    raise(new Error('before consent'));
    await client.flush(1_000);
    expect(delivered).toEqual([]);

    writeWorkshopErrorReportingPreference(true);
    const cause = new Error('original cause');
    raise(new TypeError('original failure', { cause }));
    await client.flush(1_000);
    expect(delivered).toHaveLength(1);
    const event = delivered[0]![1].find(([header]) => header.type === 'event')?.[1] as ErrorEvent;
    expect(event.exception?.values).toEqual(expect.arrayContaining([
      expect.objectContaining({ type: 'Error', value: cause.message }),
      expect.objectContaining({ type: 'TypeError', value: 'original failure' }),
    ]));

    writeWorkshopErrorReportingPreference(false);
    raise(new Error('after revocation'));
    await client.flush(1_000);
    expect(delivered).toHaveLength(1);
  });
});
