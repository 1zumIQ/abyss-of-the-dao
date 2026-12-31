import { describe, expect, it } from 'vitest';

import { parseSentryDsn, readEnabledSentryDsn } from '@daoyuan/monitoring/sentry';

describe('public Sentry destinations', () => {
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
