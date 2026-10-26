import { afterEach, describe, expect, it, vi } from 'vitest';
import { isWikiBrowserReportingAvailable } from './browser-reporting';

afterEach(() => vi.unstubAllEnvs());

describe('Wiki browser reporting deployment', () => {
  it.each([
    { enabled: 'true', dsn: 'https://public@sentry.example/42', available: true },
    { enabled: 'false', dsn: 'https://public@sentry.example/42', available: false },
    { enabled: 'TRUE', dsn: 'https://public@sentry.example/42', available: false },
    { enabled: 'true', dsn: 'invalid', available: false },
  ])('exposes reporting only for a valid enabled deployment ($enabled, $dsn)', ({ enabled, dsn, available }) => {
    vi.stubEnv('NEXT_PUBLIC_DAOYUAN_WIKI_SENTRY_ENABLED', enabled);
    vi.stubEnv('NEXT_PUBLIC_SENTRY_DSN', dsn);
    expect(isWikiBrowserReportingAvailable()).toBe(available);
  });
});
