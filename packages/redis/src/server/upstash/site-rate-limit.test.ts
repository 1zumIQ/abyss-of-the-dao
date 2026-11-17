import { afterEach, describe, expect, it, vi } from 'vitest';

const connection = {
  url: 'https://site-rate-limit.example',
  token: 'test-token',
  failurePhasePrefix: 'test.redis',
};
const subject = 'a'.repeat(64);
const otherSubject = 'b'.repeat(64);

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('site request quota', () => {
  it('shares a quota across independent Worker runtimes and isolates users and environments', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-11T12:00:01Z'));
    const buckets = new Map<string, number>();
    vi.stubGlobal('fetch', vi.fn(async (_url: unknown, init: RequestInit) => {
      const [, , , key, limit, , amount] = JSON.parse(String(init.body)) as [
        string, string, number, string, number, number, number,
      ];
      const count = (buckets.get(key) ?? 0) + Number(amount);
      buckets.set(key, count);
      return Response.json({ result: [count, limit] });
    }));
    const wiki = (await import('./site-rate-limit')).createUpstashSiteRateLimiter({
      ...connection,
      environment: 'production',
    });
    vi.resetModules();
    const { createUpstashSiteRateLimiter } = await import('./site-rate-limit');
    const workshop = createUpstashSiteRateLimiter({ ...connection, environment: 'production' });
    const preview = createUpstashSiteRateLimiter({ ...connection, environment: 'preview' });

    for (let i = 0; i < 119; i += 1) await wiki(subject);
    await expect(workshop(subject)).resolves.toEqual({ allowed: true });
    await expect(wiki(subject)).resolves.toEqual({ allowed: false, retryAfterSeconds: 59 });
    await expect(workshop(otherSubject)).resolves.toEqual({ allowed: true });
    await expect(preview(subject)).resolves.toEqual({ allowed: true });

    vi.setSystemTime(new Date('2026-11-11T12:01:01Z'));
    await expect(wiki(subject)).resolves.toEqual({ allowed: true });
  });

  it('rejects provider failure without retrying an uncertain write', async () => {
    const fetch = vi.fn().mockRejectedValue(new TypeError('network failure'));
    vi.stubGlobal('fetch', fetch);
    const { createUpstashSiteRateLimiter } = await import('./site-rate-limit');
    const admit = createUpstashSiteRateLimiter({
      ...connection,
      environment: 'development',
    });

    await expect(admit(subject)).rejects.toThrow('network failure');
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});
