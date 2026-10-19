/** @vitest-environment jsdom */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getClient, getCurrentScope } from '@sentry/browser';
import type { Envelope, ErrorEvent } from '@sentry/core';
import * as Sentry from '@sentry/nextjs';
import { WorkshopCryptoError } from '@daoyuan/catalog/embed/protocol/workshop-crypto';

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
  const reporter = await import('./index');
  return { ...preference, ...reporter, loadWorkshopBrowserObservability };
}

function outgoingEvents(): ErrorEvent[] {
  return delivered.flatMap(([, items]) => items
    .filter(([header]) => header.type === 'event')
    .map(([, event]) => event as ErrorEvent));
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
    fixture.loadWorkshopBrowserObservability(deployment, destination, 'preview');
    await vi.dynamicImportSettled();
    expect(getClient()).toBeUndefined();
    const output = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const failureId = fixture.reportWorkshopClientFailure(new Error('local failure'), {
      subsystem: 'session', operation: 'preview_start',
    });
    expect(failureId).toBeTypeOf('string');
    expect(output.mock.calls[0]?.[0]).toContain(failureId);
    expect(delivered).toEqual([]);
  });

  it.each(['error', 'unhandledrejection'] as const)('sends a global %s and its cause only while the user opts in', async (kind) => {
    const fixture = await createFixture();
    fixture.loadWorkshopBrowserObservability('true', dsn, 'preview');
    fixture.writeWorkshopErrorReportingPreference(true);
    await vi.dynamicImportSettled();
    const client = getClient()!;
    const cause = new Error('original cause');
    const error = new TypeError('original failure', { cause });
    raise(error, kind);
    await client.flush(1_000);
    const [event] = outgoingEvents();
    expect(event?.environment).toBe('preview');
    expect(event).not.toHaveProperty('fingerprint');
    expect(event?.exception?.values).toEqual(expect.arrayContaining([
      expect.objectContaining({ type: cause.name, value: cause.message }),
      expect.objectContaining({ type: error.name, value: error.message }),
    ]));

    fixture.writeWorkshopErrorReportingPreference(false);
    raise(new Error('after opt-out'), kind);
    await client.flush(1_000);
    expect(delivered).toHaveLength(1);
    fixture.writeWorkshopErrorReportingPreference(true);
    fixture.loadWorkshopBrowserObservability('true', dsn, 'preview');
    await vi.dynamicImportSettled();
    raise(new Error('after renewed consent'), kind);
    await getClient()!.flush(1_000);
    expect(delivered).toHaveLength(2);
  });

  it('reports a thrown object with its related diagnostic input after consent', async () => {
    const fixture = await createFixture();
    fixture.writeWorkshopErrorReportingPreference(true);
    fixture.loadWorkshopBrowserObservability('true', dsn, 'preview');
    await vi.dynamicImportSettled();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    fixture.reportWorkshopClientFailure({ code: 'invalid-rule', input: { findRegex: '[', enabled: true } }, {
      subsystem: 'session', operation: 'local_preview_check',
    });
    await getClient()!.flush(1_000);
    expect(outgoingEvents()).toHaveLength(1);
    expect(JSON.stringify(outgoingEvents()[0])).toContain('invalid-rule');
    expect(JSON.stringify(outgoingEvents()[0])).toContain('findRegex');
  });

  it('keeps owned error details and watermarks under the same consent and preview environment', async () => {
    const fixture = await createFixture();
    fixture.writeWorkshopErrorReportingPreference(true);
    fixture.loadWorkshopBrowserObservability('true', dsn, 'preview');
    await vi.dynamicImportSettled();
    const output = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const error = Object.assign(
      new TypeError('original owned failure', { cause: new Error('original cause') }),
      { diagnosticInput: 'related entry content' },
    );
    const context = {
      subsystem: 'registry', operation: 'local_preview_start',
      failureId: 'e34c4d4a-44fe-4396-b124-946c000d6f26',
      errorProjection: {
        kind: 'WorkshopPreviewFailure', code: 'REGISTRY_LOAD_FAILED',
        reason: 'INDEX_INTEGRITY_INVALID', classification: 'registry',
        phase: 'registry-load', retryable: true,
      },
    } as const;
    const failureId = fixture.reportWorkshopClientFailure(error, context);
    fixture.reportWorkshopClientFailure(error, context);
    fixture.reportWorkshopClientWatermark({ operation: 'check_client_profile', counters: { nodes: 12 } });
    await getClient()!.flush(1_000);
    const [failure, watermark] = outgoingEvents();
    expect(outgoingEvents()).toHaveLength(2);
    expect(failureId).toBe(context.failureId);
    expect(output).toHaveBeenCalledOnce();
    expect(output.mock.calls[0]?.[0]).toContain(failureId);
    expect(failure).toMatchObject({
      environment: 'preview', tags: { 'workshop.failure_id': failureId },
      contexts: { workshop: { failureId, environment: 'preview', operation: context.operation } },
    });
    expect(failure?.fingerprint).toEqual([
      'workshop', 'registry', 'local_preview_start', 'INDEX_INTEGRITY_INVALID', 'registry-load',
    ]);
    expect(failure?.exception?.values).toEqual(expect.arrayContaining([
      expect.objectContaining({ type: 'Error', value: 'original cause' }),
      expect.objectContaining({ type: 'TypeError', value: error.message }),
    ]));
    expect(JSON.stringify(failure)).toContain(error.diagnosticInput);
    expect(watermark).toMatchObject({
      environment: 'preview', level: 'warning',
      contexts: { workshop: {
        environment: 'preview',
        error: { code: 'client-profile-watermark', counters: { nodes: 12 } },
      } },
    });

    fixture.writeWorkshopErrorReportingPreference(false);
    fixture.reportWorkshopClientFailure(new Error('after withdrawal'), context);
    fixture.reportWorkshopClientWatermark({ operation: 'check_client_profile', counters: { nodes: 13 } });
    await getClient()!.flush(1_000);
    expect(outgoingEvents()).toHaveLength(2);
  });

  it('keeps server-digest errors owned by the server reporter', async () => {
    const fixture = await createFixture();
    fixture.writeWorkshopErrorReportingPreference(true);
    fixture.loadWorkshopBrowserObservability('true', dsn, 'preview');
    await vi.dynamicImportSettled();
    const output = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const context = { subsystem: 'session', operation: 'preview_start' } as const;
    fixture.reportWorkshopClientFailure(Object.assign(new Error('server failure'), { digest: 'server-owned' }), context);
    await getClient()!.flush(1_000);
    expect(output).toHaveBeenCalledTimes(1);
    expect(delivered).toEqual([]);
  });

  it.each(['CRYPTO_UNAVAILABLE', 'CRYPTO_ALGORITHM_UNSUPPORTED', 'CRYPTO_OPERATION_FAILED'] as const)(
    'preserves the safe %s grouping and diagnostic identity without crypto', async (reason) => {
      const fixture = await createFixture();
      fixture.writeWorkshopErrorReportingPreference(true);
      fixture.loadWorkshopBrowserObservability('true', dsn, 'preview');
      await vi.dynamicImportSettled();
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const error = new WorkshopCryptoError(reason, 'SHA-256', 'digest');
      vi.stubGlobal('crypto', undefined);
      try {
        const failureId = fixture.reportWorkshopClientFailure(error, {
          subsystem: 'registry', operation: 'artifact_download',
          errorProjection: { kind: error.name, code: error.code, reason: error.reason },
        });
        await getClient()!.flush(1_000);
        const [event] = outgoingEvents();
        expect(failureId).toBe('00000000-0000-4000-8000-000000000000');
        expect(event?.fingerprint).toEqual(['workshop', 'registry', 'artifact_download', reason]);
        expect(event?.tags?.['workshop.failure_id']).toBe(failureId);
      } finally {
        vi.unstubAllGlobals();
      }
    },
  );

  it('keeps the original failure usable when console and SDK capture throw', async () => {
    const fixture = await createFixture();
    fixture.writeWorkshopErrorReportingPreference(true);
    fixture.loadWorkshopBrowserObservability('true', dsn, 'preview');
    await vi.dynamicImportSettled();
    vi.spyOn(console, 'error').mockImplementation(() => { throw new Error('console unavailable'); });
    vi.spyOn(Sentry, 'captureException').mockImplementationOnce(() => { throw new Error('SDK unavailable'); });
    const error = new Error('original business failure');
    expect(() => fixture.reportWorkshopClientFailure(error, { subsystem: 'session', operation: 'preview_start' })).not.toThrow();
    await getClient()!.flush(1_000);
    expect(error.message).toBe('original business failure');
    expect(delivered).toEqual([]);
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
      fixture.loadWorkshopBrowserObservability('true', dsn, 'preview');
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
    fixture.loadWorkshopBrowserObservability('true', dsn, 'preview');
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
