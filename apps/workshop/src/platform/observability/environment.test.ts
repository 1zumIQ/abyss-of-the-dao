import { describe, expect, it } from 'vitest';

import { readWorkshopSentryDsn } from './environment';

describe('Workshop Sentry environment', () => {
  it.each(['false', 'TRUE', undefined])('keeps reporting disabled with flag %s', (enabled) => {
    const dsn = 'https://public_key@sentry.example/42';
    expect(readWorkshopSentryDsn({
      DAOYUAN_WORKSHOP_SENTRY_ENABLED: enabled,
      SENTRY_DSN: dsn,
    })).toBeNull();
  });

  it.each(['https://public_key@sentry.example/42', 'invalid'])('uses the shared DSN policy when enabled: %s', (dsn) => {
    const expected = dsn === 'invalid' ? null : dsn;
    expect(readWorkshopSentryDsn({
      DAOYUAN_WORKSHOP_SENTRY_ENABLED: 'true',
      SENTRY_DSN: dsn,
    })).toBe(expected);
  });
});
