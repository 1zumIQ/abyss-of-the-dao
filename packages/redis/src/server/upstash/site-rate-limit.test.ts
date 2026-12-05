import { errors } from '@upstash/redis';
import { readRuntimeFailureFacts } from '@daoyuan/monitoring/failure-phase';
import { afterEach, describe, expect, it, vi } from 'vitest';

const connection = {
  url: 'https://site-rate-limit.example',
  token: 'test-token',
};
const subject = 'a'.repeat(64);
const otherSubject = 'b'.repeat(64);

/** How the fake Upstash endpoint treats one HTTP request. */
type Transport =
  | 'reply'
  | { replyAfterMs: number }
  | 'network failure'
  | 'no reply'
  | 'stalled body'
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
    if (typeof transport === 'object' && 'body' in transport) {
      return Promise.resolve(Response.json(transport.body));
    }
    const signal = init.signal!;
    if (transport === 'stalled body') {
      return Promise.resolve(new Response(new ReadableStream({
        start(controller) {
          signal.addEventListener('abort', () => controller.error(signal.reason), { once: true });
        },
      })));
    }
    return new Promise<Response>((resolve, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason), { once: true });
      if (typeof transport === 'object' && 'replyAfterMs' in transport) {
        setTimeout(() => resolve(reply(init)), transport.replyAfterMs);
      }
    });
  });
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

function commands(fetch: ReturnType<typeof upstash>) {
  return fetch.mock.calls.map(([, init]) => (JSON.parse(String(init.body)) as [string, ...unknown[]])[0]);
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
    'retries once and admits after a pre-header %s',
    async (transport) => {
      useFakeClock();
      const fetch = upstash(transport);
      const admission = (await siteRateLimiter())(subject);

      await vi.advanceTimersByTimeAsync(1_000);

      await expect(admission).resolves.toEqual({ allowed: true });
      expect(fetch).toHaveBeenCalledTimes(2);
    },
  );

  it('propagates the body timeout after HTTP 200 headers without charging again', async () => {
    useFakeClock();
    const fetch = upstash('stalled body');
    const admission = (await siteRateLimiter())(subject);

    await Promise.allSettled([admission, vi.advanceTimersByTimeAsync(1_000)]);

    expect(fetch).toHaveBeenCalledOnce();
    await expect(admission).rejects.toBe(fetch.mock.calls[0][1].signal!.reason);
  });

  it('stops after two requests when a network failure is followed by a timeout', async () => {
    useFakeClock();
    const fetch = upstash('network failure', 'no reply');
    const admission = (await siteRateLimiter())(subject);

    await Promise.all([
      expect(admission).rejects.toMatchObject({ name: 'TimeoutError' }),
      vi.advanceTimersByTimeAsync(1_000),
    ]);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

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

  it.each([
    ['a Redis error', Response.json({ error: 'WRONGPASS invalid password' }, { status: 401 }), errors.UpstashError],
    ['invalid JSON containing NOSCRIPT', new Response('NOSCRIPT'), errors.UpstashJSONParseError],
  ] as const)('propagates %s without charging again', async (_kind, response, error) => {
    const fetch = upstash().mockResolvedValueOnce(response);
    const admission = (await siteRateLimiter())(subject);

    await expect(admission).rejects.toBeInstanceOf(error);
    expect(fetch).toHaveBeenCalledOnce();
  });

  it('reports a Redis error without the subject its quota key carries', async () => {
    const echoedSubject = '5ec7e75a'.repeat(8);
    upstash().mockResolvedValueOnce(Response.json({ error: 'WRONGPASS invalid password' }, { status: 401 }));
    const failure: unknown = await (await siteRateLimiter())(echoedSubject).catch((thrown: unknown) => thrown);
    const facts = readRuntimeFailureFacts(failure);

    expect(failure).toBeInstanceOf(errors.UpstashError);
    expect(facts.exception?.message).toContain('WRONGPASS invalid password');
    expect(JSON.stringify(facts)).not.toContain(echoedSubject);
  });

  it('runs the quota script after Redis reports a NOSCRIPT miss', async () => {
    const fetch = upstash({ body: { error: 'NOSCRIPT No matching script. Please use EVAL.' } });
    const admit = await siteRateLimiter();

    await expect(admit(subject)).resolves.toEqual({ allowed: true });
    expect(commands(fetch)).toEqual(['evalsha', 'eval']);
  });

  it('propagates a pre-header NOSCRIPT failure after two EVALSHA attempts', async () => {
    const cause = new TypeError('NOSCRIPT in transport error');
    const fetch = upstash().mockRejectedValue(cause);
    const admit = await siteRateLimiter();

    await expect(admit(subject)).rejects.toBe(cause);
    expect(commands(fetch)).toEqual(['evalsha', 'evalsha']);
  });

  it.each([
    {},
    { result: 17 },
    { result: [null, 120] },
    { result: [-1, 120] },
    { result: [0, 120] },
    { result: [120.5, 120] },
    { result: [Number.MAX_SAFE_INTEGER + 1, 120] },
    { result: ['1', 120] },
    { result: [{}, 120] },
    { result: [1, '120'] },
    { result: [1, 121] },
  ])('rejects an invalid fixed-window reply %j without retrying or caching it', async (body) => {
    const fetch = upstash({ body });
    const admit = await siteRateLimiter();

    await expect(admit(subject)).rejects.toBeInstanceOf(TypeError);
    expect(fetch).toHaveBeenCalledOnce();
    await expect(admit(subject)).resolves.toEqual({ allowed: true });
  });
});
