/** @vitest-environment jsdom */

import type { Envelope, ErrorEvent } from '@sentry/core';
import { beforeEach, describe, expect, it } from 'vitest';

import {
  WORKSHOP_ERROR_REPORTING_STORAGE_KEY,
  writeWorkshopErrorReportingPreference,
} from './error-reporting-preference';
import {
  guardWorkshopBrowserTransport,
  sanitizeConsentedWorkshopBrowserSentryEvent,
} from './sentry-privacy';

function envelope(event: ErrorEvent, attachment?: string): Envelope {
  return [{}, [
    [{ type: 'event' }, event],
    ...(attachment === undefined ? [] : [[{ type: 'attachment' }, attachment]]),
  ]] as Envelope;
}

beforeEach(() => {
  writeWorkshopErrorReportingPreference(false);
  window.localStorage.clear();
});

describe('Workshop browser error privacy', () => {
  it('retains exception location and text without unrelated private content', () => {
    writeWorkshopErrorReportingPreference(true);
    const secret = 'private content outside the exception';
    const error = Object.assign(new TypeError('role error'), { privatePayload: secret });
    const frame = { filename: 'https://example.test/error.js?details=private', function: 'apply', lineno: 17 };
    const sent = sanitizeConsentedWorkshopBrowserSentryEvent({
      type: undefined,
      request: { url: secret, headers: { Cookie: secret } },
      user: { email: secret },
      extra: { privatePayload: secret },
      breadcrumbs: [{ message: secret }],
      exception: { values: [{
        type: error.name, value: error.message,
        stacktrace: { frames: [{ ...frame, context_line: secret, vars: { secret } }] },
      }] },
    }, { originalException: error });

    expect(sent?.exception?.values?.[0]).toMatchObject({
      type: error.name, value: error.message, stacktrace: { frames: [frame] },
    });
    expect(JSON.stringify(sent)).not.toContain(secret);
    for (const field of ['request', 'user', 'extra', 'breadcrumbs']) expect(sent).not.toHaveProperty(field);
  });

  it('does not copy a thrown object or its raw event text into the report', () => {
    writeWorkshopErrorReportingPreference(true);
    const secret = 'private thrown object';
    const sent = sanitizeConsentedWorkshopBrowserSentryEvent({
      type: undefined,
      exception: { values: [{ type: 'ThrownObject', value: secret }] },
      extra: { secret },
    }, { originalException: { secret } });
    expect(sent?.exception?.values).toHaveLength(1);
    expect(JSON.stringify(sent)).not.toContain(secret);
  });

  it('sends only a sanitized single event and rechecks consent when sending', async () => {
    const delivered: Envelope[] = [];
    const transport = guardWorkshopBrowserTransport({
      send: async value => { delivered.push(value); return {}; },
      flush: async () => true,
    });
    const error = new Error('reportable error');
    const event: ErrorEvent = { type: undefined, exception: { values: [{ type: error.name, value: error.message }] } };
    const prepare = () => sanitizeConsentedWorkshopBrowserSentryEvent(event, { originalException: error })!;
    expect(prepare()).toBeNull();
    writeWorkshopErrorReportingPreference(true);
    const hint = { originalException: error, attachments: [{ filename: 'private.txt', data: 'private' }] };
    const sanitized = sanitizeConsentedWorkshopBrowserSentryEvent(event, hint)!;
    expect(hint.attachments).toEqual([]);
    await transport.send(envelope(event));
    await transport.send(envelope(sanitized, 'private attachment'));
    expect(delivered).toEqual([]);
    const allowed = prepare();
    await transport.send(envelope(allowed));
    expect(delivered).toHaveLength(1);
    await transport.send(envelope(allowed));

    for (const revoke of [
      () => writeWorkshopErrorReportingPreference(false),
      () => window.localStorage.setItem(WORKSHOP_ERROR_REPORTING_STORAGE_KEY, '{'),
    ]) {
      const queued = prepare();
      revoke();
      await transport.send(envelope(queued));
      writeWorkshopErrorReportingPreference(true);
      await transport.send(envelope(queued));
    }
    expect(delivered).toHaveLength(1);
    const payload = delivered[0]![1][0]![1] as ErrorEvent;
    expect(payload.exception?.values?.[0]?.value).toBe(error.message);
  });
});
