import { errors } from '@upstash/redis';
import { afterEach, describe, expect, it, vi } from 'vitest';

const connection = {
  url: 'https://site-rate-limit.example',
  token: 'test-token',
  failurePhasePrefix: 'test.redis',
};
const subject = 'a'.repeat(64);
const otherSubject = 'b'.repeat(64);

/** How the fake Upstash endpoint treats one HTTP request. */
type Transport =
  | 'reply'
  | { replyAfterMs: number }
  | 'network failure'
  | 'no reply'
  | 'redis error'
  | { body: unknown };

/** An in-memory fixed-window counter behind the Upstash REST transport. */
function upstash(...plan: Transport[]) {
  const buckets = new Map<string, number>();
  const reply = (init: RequestInit) => {
    const [, , , key, limit, , amount] = JSON.parse(String(init.body)) as [
      string, string, number, string, number, number, number,
    ];
    const count = (buckets.get(key) ?? 0) + Number(amount);
    buckets.set(key, count);
    return Response.json({ result: [count, limit] });
  };
  const fetch = vi.fn((_url: unknown, init: RequestInit) => {
    const transport = plan.shift() ?? 'reply';
    if (transport === 'reply') return Promise.resolve(reply(init));
    if (transport === 'network failure') return Promise.reject(new TypeError('network failure'));
    if (transport === 'redis error') {
      return Promise.resolve(Response.json({ error: 'WRONGPASS invalid password' }, { status: 401 }));
    }
    if (typeof transport === 'object' && 'body' in transport) {
      return Promise.resolve(Response.json(transport.body));
    }
    return new Promise<Response>((resolve, reject) => {
      const signal = init.signal!;
      signal.addEventListener('abort', () => reject(signal.reason), { once: true });
      if (typeof transport === 'object' && 'replyAfterMs' in transport) {
      setTimeout(() => resolve(reply(init)), transport.replyAfterMs);
    }
    });
  });
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

/** Fake clock for `AbortSignal.timeout`, which Vitest's timers do not drive. */
function useFakeClock() {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
  vi.spyOn(AbortSignal, 'timeout').mockImplementation((milliseconds) => {
    const controller = new AbortController();
    setTimeout(() => controller.abort(
      new DOMException('The operation was aborted due to timeout', 'TimeoutError'),
    ), milliseconds);
    return controller.signal;
  });
}

async function siteRateLimiter() {
  vi.resetModules();
  const { createUpstashSiteRateLimiter } = await import('./site-rate-limit');
  return createUpstashSiteRateLimiter({ ...connection, environment: 'development' });
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('site request quota', () => {
  it('shares a quota across independent Worker runtimes and isolates users and environments', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-11T12:00:01Z'));
    upstash();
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

  it('waits for a slow reply inside the attempt deadline', async () => {
    useFakeClock();
    const fetch = upstash({ replyAfterMs: 900 });
    const admission = (await siteRateLimiter())(subject);

    await vi.advanceTimersByTimeAsync(900);

    await expect(admission).resolves.toEqual({ allowed: true });
    expect(fetch).toHaveBeenCalledOnce();
  });

  it.each(['network failure', 'no reply'] as const)(
    'admits when Redis answers the request repeated after a %s',
    async (transport) => {
      useFakeClock();
      const fetch = upstash(transport);
      const admission = (await siteRateLimiter())(subject);

      await vi.advanceTimersByTimeAsync(1_000);

      await expect(admission).resolves.toEqual({ allowed: true });
      expect(fetch).toHaveBeenCalledTimes(2);
    },
  );

  it('fails closed within two attempt deadlines when Redis never replies', async () => {
    useFakeClock();
    const fetch = upstash('no reply', 'no reply');
    const admission = (await siteRateLimiter())(subject);
    const settled = vi.fn();
    admission.then(settled, settled);

    await vi.advanceTimersByTimeAsync(2_000);

    expect(settled).toHaveBeenCalledOnce();
    await expect(admission).rejects.toMatchObject({ name: 'TimeoutError' });
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('does not repeat an admission Redis answered with an error', async () => {
    const fetch = upstash('redis error');
    const admission = (await siteRateLimiter())(subject);

    await expect(admission).rejects.toBeInstanceOf(errors.UpstashError);
    expect(fetch).toHaveBeenCalledOnce();
  });

  it.each([{}, { result: 17 }])('does not repeat an admission Redis answered with %j', async (body) => {
    const fetch = upstash({ body });
    const admission = (await siteRateLimiter())(subject);

    await expect(admission).rejects.toBeInstanceOf(TypeError);
    expect(fetch).toHaveBeenCalledOnce();
  });
});
