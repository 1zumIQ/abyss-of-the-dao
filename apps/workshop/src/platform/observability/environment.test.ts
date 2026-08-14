import { describe, expect, it } from 'vitest';

import {
  readWorkshopBrowserSentryDsn,
  readWorkshopSentryDsn,
} from './environment';

describe('Workshop Sentry environment', () => {
  it('fails closed for invalid enabled DSNs', () => {
    expect(() => readWorkshopSentryDsn({
      DAOYUAN_WORKSHOP_SENTRY_ENABLED: 'true',
      SENTRY_DSN: 'invalid',
    })).not.toThrow();
    expect(readWorkshopSentryDsn({
      DAOYUAN_WORKSHOP_SENTRY_ENABLED: 'true',
      SENTRY_DSN: 'invalid',
    })).toBeNull();
    expect(readWorkshopBrowserSentryDsn('true', 'invalid')).toBeNull();
    expect(readWorkshopBrowserSentryDsn(
      'true',
      'https://public-key@sentry.example',
    )).toBeNull();
    expect(readWorkshopBrowserSentryDsn(
      'true',
      'https://public-key@sentry.example/project',
    )).toBeNull();
    expect(readWorkshopBrowserSentryDsn(
      'true',
      'https://public-key@sentry.example/42',
    )).toBeNull();
    expect(readWorkshopBrowserSentryDsn(
      'true',
      'https://%61@sentry.example/42',
    )).toBeNull();
    expect(readWorkshopBrowserSentryDsn(
      'true',
      'https://public_key@sentry.example/42?',
    )).toBeNull();
    expect(readWorkshopBrowserSentryDsn(
      'true',
      'https://public_key@sentry.example/42#',
    )).toBeNull();
  });

  it('accepts only explicitly enabled HTTPS DSNs', () => {
    const dsn = 'https://public_key@sentry.example/42';
    expect(readWorkshopSentryDsn({
      DAOYUAN_WORKSHOP_SENTRY_ENABLED: 'true',
      SENTRY_DSN: dsn,
    })).toBe(dsn);
    expect(readWorkshopBrowserSentryDsn('false', dsn)).toBeNull();
    expect(readWorkshopBrowserSentryDsn(
      'true',
      'http://public-key@sentry.example/42',
    )).toBeNull();
  });
});
