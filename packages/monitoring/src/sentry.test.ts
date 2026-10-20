import { describe, expect, it } from 'vitest';

import { parseSentryDsn, readEnabledSentryDsn, redactSentryEventUrlQueries } from '@daoyuan/monitoring/sentry';

describe('public Sentry destinations', () => {
  it('accepts a canonical public HTTPS DSN', () => {
    const dsn = 'https://public_key@sentry.example/42';
    expect(parseSentryDsn(dsn)).toBe(dsn);
  });

  it.each([
    undefined,
    'invalid',
    'http://public_key@sentry.example/42',
    'https://sentry.example/42',
    'https://public-key@sentry.example/42',
    'https://public_key:secret@sentry.example/42',
    'https://public_key@sentry.example/project',
    'https://%61@sentry.example/42',
    'https://public_key@sentry.example/42?',
    'https://public_key@sentry.example/42#',
  ])('rejects an invalid or noncanonical destination: %s', (dsn) => {
    expect(parseSentryDsn(dsn)).toBeNull();
  });

  it.each(['false', 'TRUE', undefined])('keeps a browser reporter disabled with flag %s', (enabled) => {
    expect(readEnabledSentryDsn(enabled, 'https://public_key@sentry.example/42')).toBeNull();
  });

  it.each(['https://public_key@sentry.example/42', 'invalid'])('applies the destination policy when a browser reporter is enabled: %s', (dsn) => {
    expect(readEnabledSentryDsn('true', dsn)).toBe(dsn === 'invalid' ? null : dsn);
  });
});

describe('Sentry event URL query redaction', () => {
  const signedUrl = 'https://bucket.example/object?X-Amz-Credential=key&X-Amz-Signature=secret';
  const redactedUrl = 'https://bucket.example/object?[Redacted]';

  it('redacts error text and keeps the rest of the event', () => {
    const frames = [{ filename: 'https://workshop.example/chunk.js?v=1' }];
    const event = {
      event_id: 'event',
      message: `failed ${signedUrl}`,
      logentry: { message: 'failed %s', params: [signedUrl] },
      exception: {
        values: [
          { type: 'TypeError', value: `cause ${signedUrl}`, stacktrace: { frames } },
          { type: 'Error', value: `GET ${signedUrl} returned 503` },
        ],
      },
      breadcrumbs: [{ category: 'fetch', message: signedUrl, data: { method: 'PUT', url: signedUrl, status_code: 403 } }],
      extra: { attempts: [{ url: signedUrl }] },
      contexts: { Error: { url: signedUrl, code: 503 } },
    };

    expect(redactSentryEventUrlQueries(event)).toEqual({
      event_id: 'event',
      message: `failed ${redactedUrl}`,
      logentry: { message: 'failed %s', params: [redactedUrl] },
      exception: {
        values: [
          { type: 'TypeError', value: `cause ${redactedUrl}`, stacktrace: { frames } },
          { type: 'Error', value: `GET ${redactedUrl} returned 503` },
        ],
      },
      breadcrumbs: [{ category: 'fetch', message: redactedUrl, data: { method: 'PUT', url: redactedUrl, status_code: 403 } }],
      extra: { attempts: [{ url: redactedUrl }] },
      contexts: { Error: { url: redactedUrl, code: 503 } },
    });
    expect(event.exception.values[1]?.value).toBe(`GET ${signedUrl} returned 503`);
  });

  it('keeps cyclic data and text without URL queries', () => {
    const data: Record<string, unknown> = { url: signedUrl };
    data.self = data;
    const event = redactSentryEventUrlQueries({ extra: { data } });
    expect((event.extra as { data: Record<string, unknown> }).data.url).toBe(redactedUrl);
    expect(redactSentryEventUrlQueries({ level: 'error', message: 'plain' })).toEqual({ level: 'error', message: 'plain' });
  });
});
