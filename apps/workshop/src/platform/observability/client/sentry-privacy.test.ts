/** @vitest-environment jsdom */

import type { Envelope, ErrorEvent, Transport } from '@sentry/core';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  WORKSHOP_ERROR_REPORTING_STORAGE_KEY,
  writeWorkshopErrorReportingPreference,
} from './error-reporting-preference';
import {
  guardWorkshopBrowserTransport,
  sanitizeConsentedWorkshopBrowserSentryEvent,
} from './sentry-privacy';

function eventEnvelope(event: ErrorEvent, attachment?: string): Envelope {
  return [{ event_id: '0123456789abcdef0123456789abcdef', sent_at: new Date().toISOString() }, [
    [{ type: 'event' }, event],
    ...(attachment === undefined ? [] : [[
      { type: 'attachment', filename: 'private.txt', length: attachment.length },
      attachment,
    ]]),
  ]] as Envelope;
}

describe('consented Workshop browser Sentry privacy gate', () => {
  beforeEach(() => {
    writeWorkshopErrorReportingPreference(false);
    window.localStorage.clear();
  });

  it('drops events at the final send boundary until consent is valid and after opt-out', () => {
    const error = new Error('角色的私有错误');
    const event = { type: undefined, exception: { values: [{ type: 'Error', value: error.message }] } };

    expect(sanitizeConsentedWorkshopBrowserSentryEvent(event, { originalException: error })).toBeNull();
    window.localStorage.setItem(WORKSHOP_ERROR_REPORTING_STORAGE_KEY, '{');
    expect(sanitizeConsentedWorkshopBrowserSentryEvent(event, { originalException: error })).toBeNull();

    expect(writeWorkshopErrorReportingPreference(true)).toBe(true);
    expect(sanitizeConsentedWorkshopBrowserSentryEvent(event, { originalException: error })).not.toBeNull();
    expect(writeWorkshopErrorReportingPreference(false)).toBe(true);
    expect(sanitizeConsentedWorkshopBrowserSentryEvent(event, { originalException: error })).toBeNull();
  });

  it('keeps Error name, message, stack frames, and SDK cause chain while removing other data', () => {
    writeWorkshopErrorReportingPreference(true);
    const cause = new Error('世界书中的秘密');
    const error = Object.assign(new Error('角色的秘密', { cause }), {
      name: 'WorkshopPreviewFailure',
      privatePayload: '不应上传的对象属性',
    });
    const event = {
      type: undefined,
      request: { url: 'https://example.test/?secret=1', headers: { Cookie: 'private' } },
      user: { email: 'private@example.test' },
      extra: { privatePayload: error.privatePayload },
      breadcrumbs: [{ message: 'private navigation' }],
      exception: {
        values: [
          {
            type: 'Error',
            value: cause.message,
            stacktrace: { frames: [{
              filename: 'https://example.test/cause.js?details=private',
              function: 'readWorldbook',
              lineno: 8,
              context_line: 'const worldbook = "private content"',
              vars: { worldbook: 'private content' },
            }] },
          },
          {
            type: error.name,
            value: error.message,
            stacktrace: { frames: [{
              filename: 'https://example.test/workshop.js?details=private',
              function: 'applyPreview',
              lineno: 12,
              colno: 3,
              context_line: 'const character = "private content"',
            }] },
          },
        ],
      },
    } satisfies ErrorEvent;

    const sent = sanitizeConsentedWorkshopBrowserSentryEvent(event, { originalException: error });
    expect(sent?.exception?.values).toEqual([
      {
        type: 'Error',
        value: cause.message,
        stacktrace: { frames: [{
          filename: 'https://example.test/cause.js?details=private',
          function: 'readWorldbook',
          lineno: 8,
        }] },
      },
      {
        type: error.name,
        value: error.message,
        stacktrace: { frames: [{
          filename: 'https://example.test/workshop.js?details=private',
          function: 'applyPreview',
          lineno: 12,
          colno: 3,
        }] },
      },
    ]);
    const serialized = JSON.stringify(sent);
    expect(serialized).not.toMatch(/private@example|private navigation|private content|不应上传的对象属性|Cookie/u);
    expect(sent).not.toHaveProperty('request');
    expect(sent).not.toHaveProperty('user');
    expect(sent).not.toHaveProperty('extra');
    expect(sent).not.toHaveProperty('breadcrumbs');
  });

  it('keeps safe default projection for a consented non-Error event', () => {
    writeWorkshopErrorReportingPreference(true);
    const sent = sanitizeConsentedWorkshopBrowserSentryEvent({
      type: undefined,
      exception: { values: [{ type: 'ThrownObject', value: 'unsafe raw value' }] },
      extra: { privatePayload: 'private' },
    }, { originalException: { secret: 'private' } });

    expect(sent?.exception?.values?.[0]).toMatchObject({
      type: 'UnknownFailure',
      value: 'UnknownFailure',
    });
    expect(JSON.stringify(sent)).not.toContain('unsafe raw value');
  });

  it('clears attachments and admits only one sanitized event at the final transport', async () => {
    writeWorkshopErrorReportingPreference(true);
    const send = vi.fn(async () => ({ statusCode: 200 }));
    const flush = vi.fn(async () => true);
    const transport = guardWorkshopBrowserTransport({ send, flush } satisfies Transport);
    const error = new Error('角色的秘密');
    const hint = { originalException: error, attachments: [{ filename: 'private.txt', data: 'private attachment' }] };
    const sanitized = sanitizeConsentedWorkshopBrowserSentryEvent({
      type: undefined,
      exception: { values: [{ type: 'Error', value: error.message }] },
    }, hint);

    expect(hint.attachments).toEqual([]);
    expect(sanitized).not.toBeNull();
    await transport.send(eventEnvelope(sanitized!, 'private attachment'));
    expect(send).not.toHaveBeenCalled();

    const sanitizedAgain = sanitizeConsentedWorkshopBrowserSentryEvent({
      type: undefined,
      exception: { values: [{ type: 'Error', value: error.message }] },
    }, { originalException: error });
    await transport.send(eventEnvelope(sanitizedAgain!));
    expect(send).toHaveBeenCalledOnce();
    await transport.send(eventEnvelope(sanitizedAgain!));
    expect(send).toHaveBeenCalledOnce();
    await transport.flush(100);
    expect(flush).toHaveBeenCalledWith(100);
  });

  it('blocks SDK-internal events and revokes an already sanitized queued event', async () => {
    writeWorkshopErrorReportingPreference(true);
    const send = vi.fn(async () => ({ statusCode: 200 }));
    const transport = guardWorkshopBrowserTransport({
      send,
      flush: async () => true,
    });
    const error = new Error('内部异常可能含私有内容');
    const internalEvent: ErrorEvent = {
      type: undefined,
      exception: { values: [{ type: 'Error', value: error.message }] },
    };
    await transport.send(eventEnvelope(internalEvent));
    expect(send).not.toHaveBeenCalled();

    const sanitized = sanitizeConsentedWorkshopBrowserSentryEvent(internalEvent, { originalException: error });
    expect(sanitized).not.toBeNull();
    writeWorkshopErrorReportingPreference(false);
    await transport.send(eventEnvelope(sanitized!));
    expect(send).not.toHaveBeenCalled();

    writeWorkshopErrorReportingPreference(true);
    await transport.send(eventEnvelope(sanitized!));
    expect(send).not.toHaveBeenCalled();
  });
});
