import { errors } from '@upstash/redis';
import { readRuntimeFailureFacts } from '@daoyuan/monitoring/failure-phase';
import * as Effect from 'effect/Effect';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { makeTestRunner, type TestRunner } from '@daoyuan/effect-kit/testing';

// An Upstash host, as deployed: the rate limit SDK tries a cached script
// (EVALSHA) only on Upstash and sends the whole script to any other host.
const connection = {
  url: 'https://site-rate-limit.upstash.io',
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
        later(transport.replyAfterMs, () => resolve(reply(init)));
      }
    });
  });
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

function commands(fetch: ReturnType<typeof upstash>) {
  return fetch.mock.calls.map(([, init]) => (JSON.parse(String(init.body)) as [string, ...unknown[]])[0]);
}

/** The attempt deadlines and the fake endpoint's slow replies run on this virtual clock. */
let clock: TestRunner | undefined;

function useVirtualClock(): TestRunner {
  clock = makeTestRunner();
  return clock;
}

/** Runs `task` once `ms` of the test's virtual time has passed. */
function later(ms: number, task: () => void): void {
  if (!clock) throw new Error('A delayed reply needs useVirtualClock()');
  clock.runner.runFork(Effect.delay(Effect.sync(task), ms));
}

/** Moves the virtual clock, then lets the SDK's Promise chain settle without time passing. */
async function advance(ms: number): Promise<void> {
  await clock!.advance(ms);
  await clock!.advance(0);
}

async function siteRateLimiter() {
  vi.resetModules();
  const { createUpstashSiteRateLimiter } = await import('./site-rate-limit');
  return createUpstashSiteRateLimiter({
    ...connection,
    environment: 'development',
    ...(clock === undefined ? {} : { runner: clock.runner }),
  });
}

afterEach(async () => {
  await clock?.dispose();
  clock = undefined;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('site request quota', () => {
  it('shares a quota across independent Worker runtimes and isolates users and environments', async () => {
    // @upstash/ratelimit places a request in its fixed window by Date.now(); only a fake Date moves that clock.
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
    useVirtualClock();
    const fetch = upstash({ replyAfterMs: 900 });
    const admission = (await siteRateLimiter())(subject);

    await advance(900);

    await expect(admission).resolves.toEqual({ allowed: true });
    expect(fetch).toHaveBeenCalledOnce();
  });

  it.each(['network failure', 'no reply'] as const)(
    'retries once and admits after a pre-header %s',
    async (transport) => {
      useVirtualClock();
      const fetch = upstash(transport);
      const admission = (await siteRateLimiter())(subject);

      await advance(1_000);

      await expect(admission).resolves.toEqual({ allowed: true });
      expect(fetch).toHaveBeenCalledTimes(2);
    },
  );

  it('propagates the body timeout after HTTP 200 headers without charging again', async () => {
    useVirtualClock();
    const fetch = upstash('stalled body');
    const admission = (await siteRateLimiter())(subject);

    await Promise.allSettled([admission, advance(1_000)]);

    expect(fetch).toHaveBeenCalledOnce();
    const failure: unknown = await admission.catch((thrown: unknown) => thrown);
    expect(failure).toMatchObject({
      _tag: 'SiteRateLimitUnavailable',
      reason: 'timeout',
      attempts: [{ stage: 'body', failure: 'timeout', elapsedMs: 1_000 }],
      cause: fetch.mock.calls[0][1].signal!.reason,
    });
  });

  it('stops after two requests when a network failure is followed by a timeout', async () => {
    useVirtualClock();
    const fetch = upstash('network failure', 'no reply');
    const admission = (await siteRateLimiter())(subject);

    await Promise.all([
      expect(admission).rejects.toMatchObject({
        attempts: [
          { stage: 'headers', failure: 'transport', elapsedMs: 0 },
          { stage: 'headers', failure: 'timeout', elapsedMs: 1_000 },
        ],
        cause: { name: 'TimeoutError' },
      }),
      advance(1_000),
    ]);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('fails closed within two attempt deadlines when Redis never replies, naming both stalled attempts', async () => {
    useVirtualClock();
    const fetch = upstash('no reply', 'no reply');
    const admission = (await siteRateLimiter())(subject);
    const settled = vi.fn();
    admission.then(settled, settled);

    await advance(2_000);

    expect(settled).toHaveBeenCalledOnce();
    const failure: unknown = await admission.catch((thrown: unknown) => thrown);
    expect(failure).toMatchObject({
      _tag: 'SiteRateLimitUnavailable',
      attempts: [
        { stage: 'headers', failure: 'timeout', elapsedMs: 1_000 },
        { stage: 'headers', failure: 'timeout', elapsedMs: 1_000 },
      ],
      cause: { name: 'TimeoutError' },
    });
    // Reports classify the failure by its cause chain: still a timeout of the quota's phase.
    expect(readRuntimeFailureFacts(failure)).toMatchObject({ errorType: 'TimeoutError' });
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it.each([
    [{ reason: 'timeout', success: true }, 'sdk-timeout'],
    [{ success: true, limit: 0, remaining: 0, reset: 0 }, 'invalid-result'],
  ])('fails closed on a limiter result that decides nothing: %j', async (result, reason) => {
    vi.doMock('@upstash/ratelimit', async (importOriginal) => {
      const sdk = await importOriginal<typeof import('@upstash/ratelimit')>();
      return { Ratelimit: class extends sdk.Ratelimit { override limit = async () => result as never; } };
    });
    try {
      await expect((await siteRateLimiter())(subject))
        .rejects.toMatchObject({ _tag: 'SiteRateLimitResultInvalid', component: 'redis', reason });
    } finally {
      vi.doUnmock('@upstash/ratelimit');
    }
  });

  it('keeps a Redis error reply after a dropped attempt, with the dropped attempt beside it', async () => {
    const fetch = upstash('network failure', { body: { error: 'WRONGPASS invalid password' } });
    const failure: unknown = await (await siteRateLimiter())(subject).catch((thrown: unknown) => thrown);

    expect(fetch).toHaveBeenCalledTimes(2);
    expect(failure).toBeInstanceOf(errors.UpstashError);
    expect(failure).toMatchObject({ siteRateLimitAttempts: [{ stage: 'headers', failure: 'transport' }] });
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

    await expect(admit(subject)).rejects.toMatchObject({
      attempts: [{ stage: 'headers', failure: 'transport' }, { stage: 'headers', failure: 'transport' }],
      cause,
    });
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
