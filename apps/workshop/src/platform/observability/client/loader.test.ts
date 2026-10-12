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
// Vitest resolves Next's server entry; use its real browser SDK exports in jsdom.
vi.mock('@sentry/nextjs', async () => import('@sentry/browser'));

const dsn = 'https://public@sentry.example/42';

async function createFixture() {
  vi.resetModules();
  const preference = await import('./error-reporting-preference');
  const { loadWorkshopBrowserObservability } = await import('./loader');
  return { ...preference, loadWorkshopBrowserObservability };
}

function raise(error: Error, kind: 'error' | 'unhandledrejection' = 'error'): void {
  // jsdom's window is separate from the global where the SDK installs platform callbacks.
  if (kind === 'error') globalThis.onerror?.(error.message, 'https://example.test/workshop.js', 8, 4, error);
  else globalThis.onunhandledrejection?.call(window, { reason: error } as PromiseRejectionEvent);
}

beforeEach(() => {
  window.localStorage.clear();
  delivered.length = 0;
  vi.doUnmock('./bootstrap');
});

afterEach(async () => {
  await vi.dynamicImportSettled();
  await getClient()?.close(1_000);
  getCurrentScope().setClient(undefined);
  vi.restoreAllMocks();
  vi.doUnmock('./bootstrap');
});

describe('Workshop browser error reporting', () => {
  it.each([
    { label: 'deployment disabled', deployment: 'false', destination: dsn, consent: true },
    { label: 'invalid destination', deployment: 'true', destination: 'invalid', consent: true },
    { label: 'no user consent', deployment: 'true', destination: dsn, consent: false },
  ])('keeps reporting inactive with $label', async ({ deployment, destination, consent }) => {
    const fixture = await createFixture();
    fixture.writeWorkshopErrorReportingPreference(consent);
    fixture.loadWorkshopBrowserObservability(deployment, destination);
    await vi.dynamicImportSettled();
    expect(getClient()).toBeUndefined();
    expect(delivered).toEqual([]);
  });

  it.each(['error', 'unhandledrejection'] as const)('sends a global %s and its cause only while the user opts in', async (kind) => {
    const fixture = await createFixture();
    fixture.loadWorkshopBrowserObservability('true', dsn);
    fixture.writeWorkshopErrorReportingPreference(true);
    await vi.dynamicImportSettled();
    const client = getClient()!;
    const cause = new Error('original cause');
    const error = new TypeError('original failure', { cause });
    raise(error, kind);
    await client.flush(1_000);
    const event = delivered[0]?.[1].find(([header]) => header.type === 'event')?.[1] as ErrorEvent;
    expect(event.exception?.values).toEqual(expect.arrayContaining([
      expect.objectContaining({ type: cause.name, value: cause.message }),
      expect.objectContaining({ type: error.name, value: error.message }),
    ]));

    fixture.writeWorkshopErrorReportingPreference(false);
    raise(new Error('after opt-out'), kind);
    await client.flush(1_000);
    expect(delivered).toHaveLength(1);
    fixture.writeWorkshopErrorReportingPreference(true);
    fixture.loadWorkshopBrowserObservability('true', dsn);
    await vi.dynamicImportSettled();
    raise(new Error('after renewed consent'), kind);
    await getClient()!.flush(1_000);
    expect(delivered).toHaveLength(2);
  });

  it('honors opt-out while the optional bootstrap is still loading', async () => {
    let requested = false;
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    vi.doMock('./bootstrap', async () => {
      requested = true;
      await gate;
      return vi.importActual<typeof import('./bootstrap')>('./bootstrap');
    });
    try {
      const fixture = await createFixture();
      fixture.loadWorkshopBrowserObservability('true', dsn);
      fixture.writeWorkshopErrorReportingPreference(true);
      await vi.waitFor(() => expect(requested).toBe(true));
      fixture.writeWorkshopErrorReportingPreference(false);
      release();
      await vi.dynamicImportSettled();
      expect(getClient()).toBeUndefined();
      fixture.writeWorkshopErrorReportingPreference(true);
      await vi.dynamicImportSettled();
      await vi.waitFor(() => expect(getClient()).toBeDefined());
      const client = getClient()!;
      raise(new Error('after delayed opt-in'));
      await client.flush(1_000);
      expect(delivered).toHaveLength(1);
    } finally {
      release();
    }
  });

  it('keeps SDK failure optional and retries on a later opt-in', async () => {
    const fixture = await createFixture();
    let attempted!: () => void;
    const failure = new Promise<void>(resolve => { attempted = resolve; });
    vi.spyOn(Sentry, 'init').mockImplementationOnce(() => {
      attempted();
      throw new Error('SDK unavailable');
    });
    fixture.writeWorkshopErrorReportingPreference(true);
    fixture.loadWorkshopBrowserObservability('true', dsn);
    await failure;
    await vi.dynamicImportSettled();
    expect(getClient()).toBeUndefined();
    fixture.writeWorkshopErrorReportingPreference(false);
    fixture.writeWorkshopErrorReportingPreference(true);
    await vi.dynamicImportSettled();
    const client = getClient()!;
    raise(new Error('after recovery'));
    await client.flush(1_000);
    expect(delivered).toHaveLength(1);
  });
});
