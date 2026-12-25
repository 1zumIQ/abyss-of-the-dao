import { describe, expect, it } from 'vitest';

import { redactSentryEventUrlQueries } from '@daoyuan/monitoring/sentry-event';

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

  it('marks cycles without restoring unredacted data and keeps plain text', () => {
    const data: Record<string, unknown> = { url: signedUrl };
    data.self = data;
    const event = redactSentryEventUrlQueries({ extra: { data } });
    expect((event.extra as { data: Record<string, unknown> }).data.url).toBe(redactedUrl);
    expect(JSON.stringify(event)).not.toContain('X-Amz-Signature');
    expect((event.extra as { data: Record<string, unknown> }).data.self).toBe('[Circular]');
    expect(redactSentryEventUrlQueries({ level: 'error', message: 'plain' })).toEqual({ level: 'error', message: 'plain' });
  });

  it('bounds diagnostic excerpts and collections while retaining totals and exception frames', () => {
    const frames = [{ filename: '/reader.ts', context_line: 'source'.repeat(1000) }];
    const text = 'x'.repeat(10_000);
    const event = redactSentryEventUrlQueries({
      exception: { values: [{ value: text, stacktrace: { frames } }] },
      extra: { inputs: Array.from({ length: 1000 }, () => ({ code: text })) },
      contexts: { workload: { count: 1000, contentChars: 10_000_000, operation: 'scan' } },
    });
    const inputs = event.extra.inputs as unknown as Array<{ code?: string; _diagnosticTruncation?: object }>;
    expect(inputs).toHaveLength(51);
    expect(inputs.at(-1)).toEqual({ _diagnosticTruncation: { totalItems: 1000, omittedItems: 950 } });
    expect(inputs[0]?.code).toBe(`${'x'.repeat(4096)} [Truncated: 10000 characters total]`);
    expect(inputs[7]?.code).toBe(' [Truncated: 10000 characters total]');
    expect(event.contexts.workload).toEqual({ count: 1000, contentChars: 10_000_000, operation: 'scan' });
    expect(event.exception.values[0]).toEqual({ value: text, stacktrace: { frames } });
    expect(JSON.stringify(event.extra).length).toBeLessThan(36_000);
  });

  it('marks omitted object fields without publishing later credential fields', () => {
    const privateToken = 'omitted-field-token-test-sentinel';
    const fields = Object.fromEntries(Array.from({ length: 60 }, (_, index) => [`field${index}`, index]));
    const event = redactSentryEventUrlQueries({ contexts: { input: { ...fields, accessToken: privateToken } } });
    expect(event.contexts.input).toMatchObject({
      field49: 49, _diagnosticTruncation: { totalFields: 61, omittedFields: 11 },
    });
    expect(event.contexts.input).not.toHaveProperty('field50');
    expect(JSON.stringify(event)).not.toContain(privateToken);
  });

  it('bounds nested short-string collections across the event and keeps owner totals first', () => {
    const rows = Array.from({ length: 50 }, () => Array.from({ length: 50 }, () => 'x'.repeat(256)));
    const event = redactSentryEventUrlQueries({
      contexts: { workload: { count: 2500, contentChars: 640_000, phase: 'scan' } },
      extra: { rows, repeated: rows },
      breadcrumbs: [{ data: { anotherCopy: rows } }],
    });
    expect(event.contexts.workload).toEqual({ count: 2500, contentChars: 640_000, phase: 'scan' });
    expect(JSON.stringify(event).length).toBeLessThan(40_000);
    expect(event.extra).toHaveProperty('_diagnosticTruncation');
    expect(event.breadcrumbs[0]?.data).toEqual({ _diagnosticTruncation: { reason: 'event-node-budget' } });
  });
});


it('retains diagnostic input while redacting credential-valued properties', () => {
  expect(redactSentryEventUrlQueries({ contexts: { input: {
    tokenCount: 30, accessToken: 'secret', headers: { authorization: 'Bearer secret' },
    private_key: 'secret', findRegex: '[', failureCode: 'DECODE_FAILED',
  } } })).toMatchObject({ contexts: { input: {
    tokenCount: 30, accessToken: '[Redacted]', headers: { authorization: '[Redacted]' },
    private_key: '[Redacted]', findRegex: '[', failureCode: 'DECODE_FAILED',
  } } });
});
