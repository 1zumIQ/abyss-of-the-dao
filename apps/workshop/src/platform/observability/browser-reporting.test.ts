import { afterEach, describe, expect, it, vi } from 'vitest';
import { isWorkshopBrowserReportingAvailable } from './browser-reporting';

afterEach(() => vi.unstubAllEnvs());

describe('Workshop browser reporting deployment', () => {
  it.each([
    { enabled: 'true', dsn: 'https://public@sentry.example/42', available: true },
    { enabled: 'false', dsn: 'https://public@sentry.example/42', available: false },
    { enabled: 'TRUE', dsn: 'https://public@sentry.example/42', available: false },
    { enabled: 'true', dsn: 'invalid', available: false },
  ])('exposes reporting only for a valid enabled deployment ($enabled, $dsn)', ({ enabled, dsn, available }) => {
    vi.stubEnv('NEXT_PUBLIC_DAOYUAN_WORKSHOP_SENTRY_ENABLED', enabled);
    vi.stubEnv('NEXT_PUBLIC_SENTRY_DSN', dsn);
    expect(isWorkshopBrowserReportingAvailable()).toBe(available);
  });
});
