/** @vitest-environment jsdom */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getClient, getCurrentScope } from '@sentry/browser';
import type { Envelope, ErrorEvent } from '@sentry/core';
import * as Sentry from '@sentry/nextjs';
import { WorkshopCryptoError } from '@daoyuan/catalog/embed/protocol/workshop-crypto';

const delivered = vi.hoisted(() => [] as Envelope[]);
const destination = vi.hoisted(() => ({ statusCode: 200 }));

vi.mock('@sentry/browser', async () => {
  const sdk = await vi.importActual<typeof import('@sentry/browser')>('@sentry/browser');
  const { createTransport, parseEnvelope } = await import('@sentry/core');
  return {
    ...sdk,
    makeFetchTransport: (options: Parameters<typeof sdk.makeFetchTransport>[0]) => createTransport(options, async request => {
      delivered.push(parseEnvelope(request.body));
      return { statusCode: destination.statusCode };
    }),
  };
});
// Vitest resolves Next's server entry; use its real browser SDK exports in jsdom.
vi.mock('@sentry/nextjs', async () => import('@sentry/browser'));

const dsn = 'https://public@sentry.example/42';
const browserBuildId = 'c42e182b-c239-46a8-a936-0456096c95df';

async function createFixture() {
  vi.resetModules();
  const preference = await import('@daoyuan/monitoring/error-reporting-preference');
  const { loadWorkshopBrowserObservability } = await import('./loader');
  const reporter = await import('@/platform/observability/browser-reporter');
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
  vi.stubEnv('__VINEXT_BUILD_ID', browserBuildId);
  window.localStorage.clear();
  delivered.length = 0;
  destination.statusCode = 200;
  vi.doUnmock('./bootstrap');
});

afterEach(async () => {
  vi.useRealTimers();
  await vi.dynamicImportSettled();
  await getClient()?.close(1_000);
  getCurrentScope().setClient(undefined);
  vi.unstubAllEnvs();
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
    fixture.writeErrorReportingPreference(consent);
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
    fixture.writeErrorReportingPreference(true);
    await vi.dynamicImportSettled();
    const client = getClient()!;
    const cause = new Error('original cause');
    const error = new TypeError('original failure', { cause });
    raise(error, kind);
    await client.flush(1_000);
    const [event] = outgoingEvents();
    expect(event?.environment).toBe('preview');
    expect(event?.release).toBe(browserBuildId);
    expect(event?.tags).toMatchObject({ 'daoyuan.runtime': 'browser' });
    expect(event).not.toHaveProperty('fingerprint');
    expect(event?.exception?.values).toEqual(expect.arrayContaining([
      expect.objectContaining({ type: cause.name, value: cause.message }),
      expect.objectContaining({ type: error.name, value: error.message }),
    ]));

    fixture.writeErrorReportingPreference(false);
    raise(new Error('after opt-out'), kind);
    await client.flush(1_000);
    expect(delivered).toHaveLength(1);
    fixture.writeErrorReportingPreference(true);
    fixture.loadWorkshopBrowserObservability('true', dsn, 'preview');
    await vi.dynamicImportSettled();
    raise(new Error('after renewed consent'), kind);
    await getClient()!.flush(1_000);
    expect(delivered).toHaveLength(2);
  });

  it('reports a thrown object with its related diagnostic input after consent', async () => {
    const fixture = await createFixture();
    fixture.writeErrorReportingPreference(true);
    fixture.loadWorkshopBrowserObservability('true', dsn, 'preview');
    await vi.dynamicImportSettled();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    fixture.reportWorkshopClientFailure({ code: 'invalid-rule', input: { findRegex: '[', enabled: true, content: 'x'.repeat(100_000) }, workload: { regexCount: 1000 } }, {
      subsystem: 'session', operation: 'local_preview_check',
    });
    await getClient()!.flush(1_000);
    expect(outgoingEvents()).toHaveLength(1);
    expect(JSON.stringify(outgoingEvents()[0])).toContain('invalid-rule');
    expect(JSON.stringify(outgoingEvents()[0])).toContain('findRegex');
    expect(JSON.stringify(outgoingEvents()[0])).toContain('100000 characters total');
    expect(JSON.stringify(outgoingEvents()[0])).toContain('regexCount');
    expect(JSON.stringify(outgoingEvents()[0]).length).toBeLessThan(20_000);
  });

  it('keeps deep cause properties distinct, redacted and bounded for cyclic chains', async () => {
    const fixture = await createFixture();
    fixture.writeErrorReportingPreference(true);
    fixture.loadWorkshopBrowserObservability('true', dsn, 'preview');
    await vi.dynamicImportSettled();
    const inner = Object.assign(new Error('crypto provider failed'), {
      algorithm: 'Ed25519', operation: 'import-key', accessToken: 'private-credential',
    });
    const middle = Object.assign(new Error('snapshot verification failed', { cause: inner }), {
      operation: 'verify-descriptor',
    });
    const outer = Object.assign(new Error('bootstrap failed', { cause: middle }), {
      operation: 'bootstrap',
    });
    inner.cause = outer;
    raise(outer);
    await getClient()!.flush(1_000);
    const [event] = outgoingEvents();
    expect(outgoingEvents()).toHaveLength(1);
    expect(event?.contexts?.Error).toMatchObject({
      operation: 'bootstrap', cause: { Error: { operation: 'verify-descriptor' } },
    });
    expect(event?.contexts?.cause_2_Error).toMatchObject({
      algorithm: 'Ed25519', operation: 'import-key', accessToken: '[Redacted]',
    });
    expect(event?.contexts).not.toHaveProperty('cause_3_Error');
    expect(JSON.stringify(event)).not.toContain('private-credential');
  });

  it('keeps owned error details and watermarks under the same consent and preview environment', async () => {
    const fixture = await createFixture();
    fixture.writeErrorReportingPreference(true);
    fixture.loadWorkshopBrowserObservability('true', dsn, 'preview');
    await vi.dynamicImportSettled();
    const output = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const error = Object.assign(
      new TypeError('original owned failure', { cause: new Error('original cause') }),
      { diagnosticInput: 'related entry content', rows: Array.from({ length: 50 }, () => Array(50).fill('value')) },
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
    expect(failure?.contexts?.client).toMatchObject({ userAgent: navigator.userAgent });
    expect(JSON.stringify(failure?.contexts)).toContain('_diagnosticTruncation');
    expect(watermark).toMatchObject({
      environment: 'preview', level: 'warning',
      contexts: { workshop: {
        environment: 'preview',
        error: { code: 'client-profile-watermark', counters: { nodes: 12 } },
      } },
    });

    fixture.writeErrorReportingPreference(false);
    fixture.reportWorkshopClientFailure(new Error('after withdrawal'), context);
    fixture.reportWorkshopClientWatermark({ operation: 'check_client_profile', counters: { nodes: 13 } });
    await getClient()!.flush(1_000);
    expect(outgoingEvents()).toHaveLength(2);
  });

  it('keeps server-digest errors owned by the server reporter', async () => {
    const fixture = await createFixture();
    fixture.writeErrorReportingPreference(true);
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
      fixture.writeErrorReportingPreference(true);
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
    fixture.writeErrorReportingPreference(true);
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
      fixture.writeErrorReportingPreference(true);
      await vi.waitFor(() => expect(requested).toBe(true));
      fixture.writeErrorReportingPreference(false);
      release();
      await vi.dynamicImportSettled();
      expect(getClient()).toBeUndefined();
      fixture.writeErrorReportingPreference(true);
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
    fixture.writeErrorReportingPreference(true);
    fixture.loadWorkshopBrowserObservability('true', dsn, 'preview');
    await failure;
    await vi.dynamicImportSettled();
    expect(getClient()).toBeUndefined();
    fixture.writeErrorReportingPreference(false);
    fixture.writeErrorReportingPreference(true);
    await vi.dynamicImportSettled();
    const client = getClient()!;
    raise(new Error('after recovery'));
    await client.flush(1_000);
    expect(delivered).toHaveLength(1);
  });
});


describe('caught HTTP diagnostics', () => {
  it('retains distinct SDK exceptions for network and JSON failures in one HTTP adapter', async () => {
    const fixture = await createFixture();
    fixture.writeErrorReportingPreference(true);
    fixture.loadWorkshopBrowserObservability('true', dsn, 'preview');
    await vi.dynamicImportSettled();
    const { requestWorkshopData } = await import('@/modules/client-data');
    const { z } = await import('zod');
    const fetch = vi.fn()
      .mockRejectedValueOnce(new TypeError('Network interrupted'))
      .mockResolvedValueOnce(new Response('{', { status: 200 }));
    vi.stubGlobal('fetch', fetch);
    try {
      await expect(requestWorkshopData('/workshop/api/fixture', z.unknown())).rejects.toMatchObject({ kind: 'network' });
      await expect(requestWorkshopData('/workshop/api/fixture', z.unknown())).rejects.toMatchObject({ kind: 'decode' });
      await getClient()!.flush(1_000);
      const events = outgoingEvents();
      expect(events).toHaveLength(2);
      for (const event of events) {
        expect(event.fingerprint).toEqual(['{{ default }}', 'workshop', 'observability', 'request_data']);
      }
      expect(events[0]?.exception?.values).toContainEqual(expect.objectContaining({ type: 'TypeError', stacktrace: expect.any(Object) }));
      expect(events[1]?.exception?.values).toContainEqual(expect.objectContaining({ type: 'SyntaxError', stacktrace: expect.any(Object) }));
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('correlates a browser failure with the server report without suppressing either owner', async () => {
    const fixture = await createFixture();
    fixture.writeErrorReportingPreference(true);
    fixture.loadWorkshopBrowserObservability('true', dsn, 'preview');
    await vi.dynamicImportSettled();
    const { requestWorkshopData } = await import('@/modules/client-data');
    const { createSanitizedWorkshopFailure, reportWorkshopHttpFailure } = await import('@/platform/observability');
    const { z } = await import('zod');
    const serverError = new Error('Database read failed');
    const serverFailure = createSanitizedWorkshopFailure(serverError, 'cloudflare-worker', {
      boundary: 'http', subsystem: 'authoring', operation: 'read_draft', httpStatus: 503,
    })!;
    const reportServer = vi.fn(() => serverFailure);
    const response = reportWorkshopHttpFailure(reportServer, serverError, 'authoring', 'read_draft', {
      response: Response.json({ schemaVersion: 1, data: { code: 'SERVICE_UNAVAILABLE', message: 'Unavailable' } }, { status: 503 }),
      status: 503,
    });
    vi.stubGlobal('fetch', vi.fn(async () => response));
    try {
      await expect(requestWorkshopData('/workshop/api/draft', z.unknown()))
        .rejects.toMatchObject({ failureId: serverFailure.failureId });
      await getClient()!.flush(1_000);
      expect(reportServer).toHaveBeenCalledOnce();
      expect(reportServer).toHaveBeenCalledWith(serverError, expect.any(Object), undefined);
      expect(outgoingEvents()).toHaveLength(1);
      expect(outgoingEvents()[0]).toMatchObject({
        tags: { 'workshop.failure_id': serverFailure.failureId, 'daoyuan.runtime': 'browser' },
        contexts: { workshop: { runtime: 'browser', failureId: serverFailure.failureId } },
        fingerprint: ['{{ default }}', 'workshop', 'observability', 'request_data'],
      });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('delivers the network cause only after consent and stops on withdrawal', async () => {
    const fixture = await createFixture();
    const { requestWorkshopData } = await import('@/modules/client-data');
    const { z } = await import('zod');
    const cause = new TypeError('Network connection interrupted');
    vi.stubGlobal('fetch', vi.fn(async () => { throw cause; }));
    const output = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const request = () => requestWorkshopData('/workshop/api/fixture', z.unknown());

    await expect(request()).rejects.toMatchObject({ kind: 'network', cause });
    expect(outgoingEvents()).toEqual([]);
    expect(output).not.toHaveBeenCalled();
    fixture.writeErrorReportingPreference(true);
    fixture.loadWorkshopBrowserObservability('true', dsn, 'preview');
    await vi.dynamicImportSettled();
    const error = await request().catch((caught: unknown) => caught);
    expect(error).toMatchObject({ cause });
    fixture.reportWorkshopClientFailure(error, { subsystem: 'session', operation: 'render_failure' });
    fixture.reportWorkshopClientFailure(error, { subsystem: 'session', operation: 'render_failure' });
    await getClient()!.flush(1_000);
    expect(outgoingEvents()).toHaveLength(1);
    expect(outgoingEvents()[0]?.fingerprint).toEqual(['{{ default }}', 'workshop', 'observability', 'request_data']);
    expect(outgoingEvents()[0]?.exception?.values).toEqual(expect.arrayContaining([
      expect.objectContaining({ type: 'TypeError', value: cause.message, stacktrace: expect.any(Object) }),
      expect.objectContaining({ type: 'WorkshopDataError' }),
    ]));
    expect(output).toHaveBeenCalledOnce();
    expect(output.mock.calls[0]?.[0]).toContain(outgoingEvents()[0]?.tags?.['workshop.failure_id']);
    fixture.writeErrorReportingPreference(false);
    await expect(request()).rejects.toMatchObject({ cause });
    await getClient()!.flush(1_000);
    expect(outgoingEvents()).toHaveLength(1);
    vi.unstubAllGlobals();
  });
});

describe('Workshop error screen diagnostics upload', () => {
  const context = { subsystem: 'session', operation: 'render_workshop' } as const;

  it('sends a failure already on screen once the user opts in, under its diagnostic ID', async () => {
    const fixture = await createFixture();
    fixture.loadWorkshopBrowserObservability('true', dsn, 'preview');
    await vi.dynamicImportSettled();
    const output = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const error = new TypeError('route render failed');
    const failureId = fixture.reportWorkshopClientFailure(error, context);
    expect(getClient()).toBeUndefined();

    const upload = fixture.sendWorkshopClientFailure(error, context);
    fixture.writeErrorReportingPreference(true);
    await expect(upload).resolves.toBe('sent');
    expect(outgoingEvents()).toHaveLength(1);
    expect(outgoingEvents()[0]).toMatchObject({
      environment: 'preview',
      tags: { 'workshop.failure_id': failureId, 'workshop.operation': context.operation },
      contexts: {
        workshop: { failureId, subsystem: context.subsystem },
        client: expect.objectContaining({ userAgent: navigator.userAgent }),
      },
      exception: { values: [expect.objectContaining({ type: 'TypeError', value: error.message })] },
    });
    expect(output).toHaveBeenCalledOnce();

    expect(fixture.reportWorkshopClientFailure(error, context)).toBe(failureId);
    await expect(fixture.sendWorkshopClientFailure(error, context)).resolves.toBe('sent');
    await getClient()!.flush(1_000);
    expect(outgoingEvents()).toHaveLength(1);
  });

  it('sends a failure raised after an opt-out once the user opts back in', async () => {
    const fixture = await createFixture();
    fixture.writeErrorReportingPreference(true);
    fixture.loadWorkshopBrowserObservability('true', dsn, 'preview');
    await vi.dynamicImportSettled();
    fixture.writeErrorReportingPreference(false);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const error = new TypeError('route render failed after opt-out');
    const failureId = fixture.reportWorkshopClientFailure(error, context);
    await getClient()!.flush(1_000);
    expect(outgoingEvents()).toHaveLength(0);

    fixture.writeErrorReportingPreference(true);
    await expect(fixture.sendWorkshopClientFailure(error, context)).resolves.toBe('sent');
    expect(outgoingEvents()).toHaveLength(1);
    expect(outgoingEvents()[0]?.tags).toMatchObject({ 'workshop.failure_id': failureId });
  });

  it('leaves server-rendered failures to the server and reports a rejected send', async () => {
    const fixture = await createFixture();
    fixture.writeErrorReportingPreference(true);
    fixture.loadWorkshopBrowserObservability('true', dsn, 'preview');
    await vi.dynamicImportSettled();
    const rendered = Object.assign(new Error('server render failed'), { digest: '2840911327' });
    await expect(fixture.sendWorkshopClientFailure(rendered, context)).resolves.toBe('recorded');

    destination.statusCode = 503;
    await expect(fixture.sendWorkshopClientFailure(new Error('rejected upload'), context)).resolves.toBe('failed');
    expect(outgoingEvents().map((event) => event.exception?.values?.at(-1)?.value)).toEqual(['rejected upload']);
  });

  it('stops waiting when the reporting SDK never starts', async () => {
    const fixture = await createFixture();
    fixture.writeErrorReportingPreference(true);
    fixture.loadWorkshopBrowserObservability('false', dsn, 'preview');
    vi.useFakeTimers();
    const upload = fixture.sendWorkshopClientFailure(new Error('blocked upload'), context);
    await vi.advanceTimersByTimeAsync(15_000);
    await expect(upload).resolves.toBe('failed');
    expect(delivered).toEqual([]);
  });
});
