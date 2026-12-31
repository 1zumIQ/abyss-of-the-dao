/** @vitest-environment jsdom */

import { captureException, getClient, withScope } from '@sentry/browser';
import type { Client, Envelope, ErrorEvent, Event, Scope, TransportMakeRequestResponse } from '@sentry/core';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { makeTestRunner } from '@daoyuan/effect-kit/testing';

import {
  captureConsentedBrowserSentryDelivery,
  createConsentedSentryFailureReporter,
  guardConsentedBrowserTransport,
  sanitizeConsentedBrowserSentryEvent,
} from '@daoyuan/monitoring/browser-sentry';
import {
  ERROR_REPORTING_STORAGE_KEY,
  writeErrorReportingPreference,
} from '@daoyuan/monitoring/error-reporting-preference';
import { redactSentryEventUrlQueries } from '@daoyuan/monitoring/sentry-event';

vi.mock('@sentry/browser', async (importActual) => ({
  ...await importActual<typeof import('@sentry/browser')>(),
  captureException: vi.fn(),
  getClient: vi.fn(),
  withScope: vi.fn(),
}));

function envelope(event: ErrorEvent, attachment?: string): Envelope {
  return [{}, [
    [{ type: 'event' }, event],
    ...(attachment === undefined ? [] : [[{ type: 'attachment' }, attachment]]),
  ]] as Envelope;
}

beforeEach(() => {
  writeErrorReportingPreference(false);
  window.localStorage.clear();
});

const sanitize = (event: ErrorEvent) => redactSentryEventUrlQueries(event);

describe('consented browser Sentry delivery', () => {
  it('retains consented exception context and browser capabilities', () => {
    writeErrorReportingPreference(true);
    const secret = 'private content outside the exception';
    const error = new TypeError('role error');
    const frame = { filename: 'https://example.test/error.js?details=private', function: 'apply', lineno: 17 };
    const debugId = '991dbb35-9e62-4273-8238-55d9c683bd44';
    const event: ErrorEvent = {
      type: undefined,
      request: { url: secret, headers: { Cookie: secret } },
      user: { email: secret },
      extra: { privatePayload: secret },
      breadcrumbs: [{ message: secret }],
      debug_meta: { images: [
        { type: 'sourcemap', code_file: frame.filename, debug_id: debugId },
        { type: 'sourcemap', code_file: secret, debug_id: debugId },
      ] },
      exception: { values: [{
        type: error.name, value: error.message,
        stacktrace: { frames: [{ ...frame, context_line: secret, vars: { secret } }] },
      }] },
    };
    const sent = sanitizeConsentedBrowserSentryEvent(event, { originalException: error }, sanitize);

    expect(sent).toMatchObject(event);
    expect(sent?.tags).toMatchObject({ 'daoyuan.runtime': 'browser' });
    expect(sent?.contexts?.client).toMatchObject({ userAgent: navigator.userAgent });
  });

  it('sends approved errors with attachments and rechecks consent when sending', async () => {
    const delivered: Envelope[] = [];
    const transport = guardConsentedBrowserTransport({
      send: async value => { delivered.push(value); return {}; },
      flush: async () => true,
    });
    const error = new Error('reportable error');
    const event: ErrorEvent = { type: undefined, exception: { values: [{ type: error.name, value: error.message }] } };
    const prepare = () => sanitizeConsentedBrowserSentryEvent(event, { originalException: error }, sanitize)!;
    expect(prepare()).toBeNull();
    writeErrorReportingPreference(true);
    const hint = { originalException: error, attachments: [{ filename: 'private.txt', data: 'private' }] };
    const sanitized = sanitizeConsentedBrowserSentryEvent(event, hint, sanitize)!;
    expect(hint.attachments).toEqual([{ filename: 'private.txt', data: 'private' }]);
    await transport.send(envelope(event));
    await transport.send(envelope(sanitized, 'private attachment'));
    expect(delivered).toHaveLength(1);
    const allowed = prepare();
    await transport.send(envelope(allowed));
    expect(delivered).toHaveLength(2);
    await transport.send(envelope(allowed));

    for (const revoke of [
      () => writeErrorReportingPreference(false),
      () => window.localStorage.setItem(ERROR_REPORTING_STORAGE_KEY, '{'),
    ]) {
      const queued = prepare();
      revoke();
      await transport.send(envelope(queued));
      writeErrorReportingPreference(true);
      await transport.send(envelope(queued));
    }
    expect(delivered).toHaveLength(2);
    const payload = delivered[0]![1][0]![1] as ErrorEvent;
    expect(payload.exception?.values?.[0]?.value).toBe(error.message);
  });
});

describe('browser Sentry delivery confirmation', () => {
  type SendListener = (event: Event, response: TransportMakeRequestResponse) => void;

  function createClient() {
    const listeners = new Set<SendListener>();
    const client = {
      on: (_hook: 'afterSendEvent', listener: SendListener) => {
        listeners.add(listener);
        return () => { listeners.delete(listener); };
      },
    } as unknown as Pick<Client, 'on'>;
    const send = (eventId: string, response: TransportMakeRequestResponse) => {
      for (const listener of [...listeners]) listener({ event_id: eventId }, response);
    };
    return { client, listeners, send };
  }

  beforeEach(() => { writeErrorReportingPreference(true); });

  it('resolves only for the captured event and stops listening once it settles', async () => {
    const sdk = createClient();
    const accepted = captureConsentedBrowserSentryDelivery(sdk.client, () => 'captured', 1_000);
    sdk.send('other', { statusCode: 200 });
    sdk.send('captured', { statusCode: 200 });
    await expect(accepted).resolves.toBe('accepted');
    expect(sdk.listeners.size).toBe(0);
  });

  it.each([
    { label: 'a rejected request', response: { statusCode: 429 } },
    { label: 'a failed or filtered send', response: {} },
  ])('reports $label as not delivered', async ({ response }) => {
    const sdk = createClient();
    const delivery = captureConsentedBrowserSentryDelivery(sdk.client, () => 'captured', 1_000);
    sdk.send('captured', response);
    await expect(delivery).resolves.toBe('rejected');
  });

  it('leaves a send without any response unconfirmed rather than failed', async () => {
    const clock = makeTestRunner();
    const sdk = createClient();
    const delivery = captureConsentedBrowserSentryDelivery(sdk.client, () => 'silent', 1_000, clock.runner);
    await clock.advance(await clock.nextWakeUp());
    await expect(delivery).resolves.toBe('unconfirmed');
    expect(sdk.listeners.size).toBe(0);
  });

  it.each([
    { label: 'after capture returns', synchronous: false },
    { label: 'before capture returns', synchronous: true },
  ])('settles a sanitizer drop $label as rejected without waiting', async ({ synchronous }) => {
    const clock = makeTestRunner();
    const sdk = createClient();
    const drop = (eventId: string) => sanitizeConsentedBrowserSentryEvent({ event_id: eventId, type: undefined }, {}, () => null);
    const delivery = captureConsentedBrowserSentryDelivery(sdk.client, () => {
      if (synchronous) drop(`dropped-${String(synchronous)}`);
      return `dropped-${String(synchronous)}`;
    }, 1_000, clock.runner);
    if (!synchronous) drop('dropped-false');
    await expect(delivery).resolves.toBe('rejected');
    expect(clock.pendingSleeps()).toBe(0);
    await clock.dispose();
  });

  it('captures nothing without consent so the failure stays eligible for a later send', () => {
    writeErrorReportingPreference(false);
    const sdk = createClient();
    const capture = vi.fn(() => 'captured');
    expect(captureConsentedBrowserSentryDelivery(sdk.client, capture, 1_000)).toBeUndefined();
    expect(capture).not.toHaveBeenCalled();
    expect(sdk.listeners.size).toBe(0);
  });

  it('reports each failure in its own annotated scope and resolves its delivery', async () => {
    const sdk = createClient();
    const scope = { setTag: vi.fn() };
    vi.mocked(captureException).mockReturnValue('captured');
    vi.mocked(getClient).mockReturnValue(sdk.client as Client);
    vi.mocked(withScope).mockImplementation(((callback: (current: Scope) => unknown) => (
      callback(scope as unknown as Scope)
    )) as typeof withScope);
    const report = createConsentedSentryFailureReporter<{ failureId: string }>(
      (annotated, failure) => { annotated.setTag('app.failure_id', failure.failureId); },
    );
    const error = new Error('render failed');

    const delivery = report({ failureId: 'failure-1' }, error);
    expect(scope.setTag).toHaveBeenCalledExactlyOnceWith('app.failure_id', 'failure-1');
    expect(captureException).toHaveBeenCalledExactlyOnceWith(error);
    sdk.send('captured', { statusCode: 200 });
    await expect(delivery).resolves.toBe('accepted');

    writeErrorReportingPreference(false);
    expect(report({ failureId: 'failure-2' }, error)).toBeUndefined();
    expect(captureException).toHaveBeenCalledOnce();
  });

  it('reports no delivery without a client or when capturing throws', async () => {
    const capture = vi.fn(() => 'captured');
    await expect(captureConsentedBrowserSentryDelivery(undefined, capture, 1_000)).resolves.toBe('rejected');
    expect(capture).toHaveBeenCalledOnce();
    const sdk = createClient();
    await expect(captureConsentedBrowserSentryDelivery(sdk.client, () => { throw new Error('capture failed'); }, 1_000))
      .resolves.toBe('rejected');
    expect(sdk.listeners.size).toBe(0);
  });
});
