import { describe, expect, it } from 'vitest';

import { parseSentryDsn } from '@daoyuan/monitoring/sentry';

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
});
