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
  it('retains consented exception context and browser capabilities', () => {
    writeWorkshopErrorReportingPreference(true);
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
    const sent = sanitizeConsentedWorkshopBrowserSentryEvent(event, { originalException: error });

    expect(sent).toMatchObject(event);
    expect(sent?.contexts?.client).toMatchObject({ userAgent: navigator.userAgent });
  });

  it('sends approved errors with attachments and rechecks consent when sending', async () => {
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
    expect(hint.attachments).toEqual([{ filename: 'private.txt', data: 'private' }]);
    await transport.send(envelope(event));
    await transport.send(envelope(sanitized, 'private attachment'));
    expect(delivered).toHaveLength(1);
    const allowed = prepare();
    await transport.send(envelope(allowed));
    expect(delivered).toHaveLength(2);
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
    expect(delivered).toHaveLength(2);
    const payload = delivered[0]![1][0]![1] as ErrorEvent;
    expect(payload.exception?.values?.[0]?.value).toBe(error.message);
  });
});
